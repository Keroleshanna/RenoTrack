import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ProjectDetailDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { StatusChip } from '../../shared/ui/status-chip';
import { BillingAddressPanel } from './billing-address-panel';
import { customerCapabilitiesFor } from './customer-capabilities';
import { projectCapabilitiesFor } from './project-capabilities';
import { ProjectInvoices } from './project-invoices';

/**
 * Wireframe **E1** — the Project, its money and its status.
 *
 * The invoices and the billing address are components of their own ({@link ProjectInvoices},
 * {@link BillingAddressPanel}); this page owns the Project they are about, and reads it again whenever
 * one of them has changed something (D81).
 *
 * A negative `remaining` is over-invoicing. BR-3 asks for a warning rather than a refusal, so it is
 * shown and never clamped.
 */
@Component({
  selector: 'app-project-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    ReactiveFormsModule,
    RouterLink,
    BillingAddressPanel,
    Dialog,
    ErrorState,
    ProjectInvoices,
    Skeleton,
    StatusChip,
  ],
  providers: [ActionRunner],
  templateUrl: './project-detail-page.html',
  styleUrl: './project-detail-page.scss',
})
export class ProjectDetailPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly actions = inject(ActionRunner);
  private readonly errors = inject(ErrorMessages);
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  protected readonly project = signal<ProjectDetailDto | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly busy = this.actions.busy;

  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  /** §5, D112: Admin F, Inspector —. Decided in the tested capability module, not here. */
  protected readonly canSeeAddress = computed(
    () => customerCapabilitiesFor(this.auth.role()).canCorrectAddress,
  );

  protected readonly can = computed(() =>
    projectCapabilitiesFor(this.auth.role(), this.project()?.status ?? 'Completed'),
  );

  /** BR-3's warning: invoiced beyond the agreed total. */
  protected readonly overInvoiced = computed(() => (this.project()?.remaining ?? 0) < 0);

  /** How much of the agreed total has been invoiced: two server figures, drawn and not printed. */
  protected readonly invoicedPercent = computed(() => {
    const project = this.project();
    return project?.agreedTotal ? Math.min(100, (project.alreadyInvoiced / project.agreedTotal) * 100) : 0;
  });

  protected readonly completeDialogOpen = signal(false);
  protected readonly overrideDialogOpen = signal(false);
  protected readonly holdDialogOpen = signal(false);
  protected readonly resumeDialogOpen = signal(false);

  protected readonly overrideForm = new FormGroup({
    reason: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loadState.set('loading');

    this.api.project(this.id).subscribe({
      next: (project) => {
        this.project.set(project);
        this.loadState.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.loadState.set('error');
      },
    });
  }

  protected reload(): void {
    this.api.project(this.id).subscribe({
      next: (project) => this.project.set(project),
      error: (error: unknown) => this.notifier.error(this.errors.for(error)),
    });
  }

  /**
   * Completes the Project (FR-8.6).
   *
   * **The override is never offered speculatively.** An override with nothing to override is a 400 by
   * design, because it would write a false justification into the audit trail (D67). It is offered for
   * the one refusal it answers, unfinished invoicing; any other conflict is reported as what it is.
   */
  protected complete(): void {
    this.actions.run(this.api.completeProject(this.id), {
      success: this.t().projectDetail.completed,
      close: () => this.completeDialogOpen.set(false),
      reload: () => this.reload(),
      refused: (error) => {
        if (error.code !== 'ProjectNotReadyToComplete') {
          return false;
        }
        this.completeDialogOpen.set(false);
        this.overrideForm.reset({ reason: '' });
        this.overrideDialogOpen.set(true);
        return true;
      },
    });
  }

  protected completeWithOverride(): void {
    if (this.overrideForm.invalid) {
      this.overrideForm.markAllAsTouched();
      return;
    }

    const reason = this.overrideForm.getRawValue().reason.trim();
    this.actions.run(this.api.completeProject(this.id, { reason }), {
      success: this.t().projectDetail.completed,
      close: () => this.overrideDialogOpen.set(false),
      reload: () => this.reload(),
    });
  }

  protected askHold(): void {
    this.holdDialogOpen.set(true);
  }

  protected askResume(): void {
    this.resumeDialogOpen.set(true);
  }

  protected putOnHold(): void {
    this.actions.run(this.api.putProjectOnHold(this.id), {
      success: this.t().projectDetail.heldMessage,
      close: () => this.holdDialogOpen.set(false),
      reload: () => this.reload(),
    });
  }

  protected resume(): void {
    this.actions.run(this.api.resumeProject(this.id), {
      success: this.t().projectDetail.resumedMessage,
      close: () => this.resumeDialogOpen.set(false),
      reload: () => this.reload(),
    });
  }
}
