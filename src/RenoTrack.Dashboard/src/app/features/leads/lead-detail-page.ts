import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, forkJoin, of, switchMap } from 'rxjs';

import {
  AngebotHeaderDto,
  InspectionDetailDto,
  LEAD_DISQUALIFICATION_REASONS,
  LeadDisqualificationReasonDto,
  LeadDto,
  UserSummaryDto,
} from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { isPast } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { ContactActions } from '../../shared/ui/contact-actions';
import { Dialog } from '../../shared/ui/dialog';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { StatusChip } from '../../shared/ui/status-chip';
import { canDisqualifyLead, canEditLeadNotes } from './lead-capabilities';
import { LeadAngebote } from './lead-angebote';
import { LeadProjects } from './lead-projects';
import { LeadTimeline } from './lead-timeline';
import { LeadVisits } from './lead-visits';

/**
 * Wireframe **C1** — one enquiry, the two actions that move it forward, and the one that ends it.
 *
 * This screen exists because a pipeline that cannot be acted on is a report. `PermissionMatrix.md`
 * §1 forbids editing a Lead's status directly (BR-7): a Lead moves **only** as a side effect of the
 * action that causes the move, and these actions live here.
 *
 * - **Schedule an Inspection** (Admin, §2 `F`, Wireframe C2). BR-13 also assigns that Inspector to
 *   the Lead, which is why no separate "assign" control exists beside it.
 * - **Start an Angebot** (Inspector, §3 `S`). The Lead's own guard is what requires `InspectionDone`
 *   first, and it surfaces as 409 — the button is offered on the state the workflow expects, and the
 *   refusal is reported rather than pre-empted.
 * - **Stop pursuing it** (Admin, BR-16, D120). Final, so it is confirmed first and needs a reason.
 *
 * **This is the customer's file.** Visits, quotes, the project and the history of all of them are on this
 * page, each loaded on its own, so one that fails costs its own panel (D139).
 */
@Component({
  selector: 'app-lead-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    ContactActions,
    Dialog,
    ErrorState,
    LeadAngebote,
    LeadProjects,
    LeadTimeline,
    LeadVisits,
    Skeleton,
    StatusChip,
  ],
  providers: [ActionRunner],
  templateUrl: './lead-detail-page.html',
  styleUrl: './lead-detail-page.scss',
})
export class LeadDetailPage {
  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly errors = inject(ErrorMessages);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly id = Number(this.route.snapshot.paramMap.get('id'));

  protected readonly lead = signal<LeadDto | null>(null);
  /** Null when they could not be read: "no quotes" and "no visits" are claims. */
  protected readonly angebote = signal<readonly AngebotHeaderDto[] | null>([]);
  protected readonly visits = signal<readonly InspectionDetailDto[] | null>([]);
  protected readonly inspectors = signal<readonly UserSummaryDto[]>([]);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly busy = this.actions.busy;

  protected readonly scheduleOpen = signal(false);
  /** Set once a visit in the past has been pointed out, so the next press means it. */
  protected readonly pastConfirmed = signal(false);
  protected readonly editContactOpen = signal(false);
  protected readonly notesOpen = signal(false);
  protected readonly assignOpen = signal(false);
  protected readonly disqualifyOpen = signal(false);
  protected readonly disqualificationReasons = LEAD_DISQUALIFICATION_REASONS;

  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  /**
   * The assigned colleague's name, falling back to the raw id.
   *
   * The Lead carries only an id, and the staff list is a separate read that can legitimately be
   * empty — an Inspector's own list may not have loaded, or the account may since have been
   * deactivated and so be absent from an `activeOnly` directory. Showing `#7` is honest in that
   * case; inventing a name, or rendering nothing, would not be.
   */
  protected readonly assignedInspectorName = computed(() => {
    const assignedId = this.lead()?.assignedInspectorId;
    if (!assignedId) {
      return this.t().leads.unassigned;
    }
    return this.inspectors().find((user) => user.id === assignedId)?.name ?? `#${assignedId}`;
  });

  /** Admin, on an enquiry nobody has been sent to yet — `Lead.MarkInspectionScheduled` requires `New`. */
  protected readonly canSchedule = computed(
    () => this.isAdmin() && this.lead()?.status === 'New',
  );

  /** Inspector, once the site visit is done — FR-4.1's guard, enforced by the Lead itself. */
  protected readonly canCreateAngebot = computed(
    () => this.auth.role() === 'inspector' && this.lead()?.status === 'InspectionDone',
  );

  protected readonly canEditNotes = computed(() => canEditLeadNotes(this.auth.role()));

  protected readonly canDisqualify = computed(() => {
    const lead = this.lead();
    return lead !== null && canDisqualifyLead(this.auth.role(), lead.status);
  });

  /** Nothing preselected: a default reason would become the recorded one. */
  protected readonly disqualifyForm = new FormGroup({
    reason: new FormControl<LeadDisqualificationReasonDto | null>(null, {
      validators: [Validators.required],
    }),
  });

  protected readonly scheduleForm = new FormGroup({
    scheduledAt: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    inspectorId: new FormControl<number | null>(null, { validators: [Validators.required] }),
  });

  protected readonly contactForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    phone: new FormControl('', { nonNullable: true }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email],
    }),
    address: new FormControl('', { nonNullable: true }),
  });

  protected readonly notesForm = new FormGroup({ notes: new FormControl('', { nonNullable: true }) });

  protected readonly assignForm = new FormGroup({
    inspectorId: new FormControl<number | null>(null, { validators: [Validators.required] }),
  });

  constructor() {
    this.load();

    // For both roles: it turns "#7" into a colleague's name. Changing an assignment stays Admin-only,
    // enforced by the endpoint and not by whether this list was loaded.
    this.api
      .staff('Inspector')
      .pipe(catchError(() => of([])))
      .subscribe((staff) => this.inspectors.set(staff.filter((user) => user.isActive)));
  }

  protected load(): void {
    this.loadState.set('loading');

    forkJoin({
      lead: this.api.lead(this.id),
      // Supplementary: neither may take the whole screen into an error state.
      angebote: this.api.leadAngebote(this.id).pipe(catchError(() => of(null))),
      visits: this.api.leadInspections(this.id).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ lead, angebote, visits }) => {
        this.lead.set(lead);
        this.angebote.set(angebote);
        this.visits.set(visits);
        this.loadState.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.loadState.set('error');
      },
    });
  }

  protected openSchedule(): void {
    this.scheduleForm.reset({ scheduledAt: '', inspectorId: this.lead()?.assignedInspectorId ?? null });
    this.pastConfirmed.set(false);
    this.scheduleOpen.set(true);
  }

  /**
   * Schedules the visit.
   *
   * `scheduledAt` is sent exactly as the `datetime-local` control produced it — a **local** wall
   * clock time with no zone suffix, which is what the API binds to a `DateTime` and what an
   * appointment actually is. Converting to UTC first would move a 09:00 site visit by an hour twice
   * a year.
   */
  protected schedule(): void {
    if (this.scheduleForm.invalid) {
      this.scheduleForm.markAllAsTouched();
      return;
    }

    const { scheduledAt, inspectorId } = this.scheduleForm.getRawValue();

    // Entering a visit that already took place is legitimate; a slipped year is the likelier cause.
    if (isPast(scheduledAt) && !this.pastConfirmed()) {
      this.pastConfirmed.set(true);
      return;
    }

    this.actions.run(this.api.scheduleInspection(this.id, scheduledAt, inspectorId!), {
      success: this.t().leadDetail.scheduled,
      close: () => this.scheduleOpen.set(false),
      reload: () => this.load(),
    });
  }

  /**
   * Starts the quote from the visit it is based on, and goes straight to it.
   *
   * The visits are read again here rather than taken from the page: the quote records which one it came
   * from, and that must be the one that is true now.
   */
  protected createAngebot(): void {
    const request = this.api.leadInspections(this.id).pipe(
      switchMap((visits) =>
        // Newest first, so this is the last one that was completed.
        this.api.createAngebot(this.id, visits.find((visit) => visit.completedAt)?.id ?? null),
      ),
    );

    this.actions.run(request, {
      success: this.t().leadDetail.angebotCreated,
      done: (angebot) => void this.router.navigate(['/angebote', angebot.id]),
    });
  }

  protected openEditContact(): void {
    const lead = this.lead();
    if (!lead) {
      return;
    }

    this.contactForm.reset({
      name: lead.name,
      phone: lead.phone ?? '',
      email: lead.email ?? '',
      address: lead.address ?? '',
    });
    this.editContactOpen.set(true);
  }

  /**
   * Saves the corrected contact details.
   *
   * All four fields are always sent, because the endpoint is a `PUT` that replaces them — clearing
   * the address box is a request to clear the address, not to leave it as it was.
   */
  protected saveContact(): void {
    if (this.contactForm.invalid) {
      this.contactForm.markAllAsTouched();
      return;
    }

    const value = this.contactForm.getRawValue();
    this.actions.run(
      this.api.updateLeadContactDetails(this.id, {
        name: value.name,
        phone: value.phone.trim() || null,
        email: value.email.trim() || null,
        address: value.address.trim() || null,
      }),
      {
        success: this.t().leadForm.updated,
        close: () => this.editContactOpen.set(false),
        reload: () => this.load(),
      },
    );
  }

  protected openNotes(): void {
    this.notesForm.reset({ notes: this.lead()?.notes ?? '' });
    this.notesOpen.set(true);
  }

  protected saveNotes(): void {
    this.actions.run(this.api.updateLeadNotes(this.id, this.notesForm.getRawValue().notes.trim() || null), {
      success: this.t().leadDetail.notesSaved,
      close: () => this.notesOpen.set(false),
      reload: () => this.load(),
    });
  }

  protected openAssign(): void {
    // Pre-selected with whoever holds it, so "change" starts from the truth rather than blank.
    this.assignForm.reset({ inspectorId: this.lead()?.assignedInspectorId ?? null });
    this.assignOpen.set(true);
  }

  protected assignInspector(): void {
    if (this.assignForm.invalid) {
      this.assignForm.markAllAsTouched();
      return;
    }

    this.actions.run(this.api.assignLeadInspector(this.id, this.assignForm.getRawValue().inspectorId!), {
      success: this.t().leadDetail.assigned,
      close: () => this.assignOpen.set(false),
      reload: () => this.load(),
    });
  }

  protected openDisqualify(): void {
    this.disqualifyForm.reset({ reason: null });
    this.disqualifyOpen.set(true);
  }

  /**
   * Ends the enquiry. A 409 means it moved on since this screen read it, so the dialog closes and
   * the current state is loaded before the Admin decides again (D115's pattern).
   */
  protected disqualify(): void {
    const lead = this.lead();
    if (!lead || this.disqualifyForm.invalid) {
      this.disqualifyForm.markAllAsTouched();
      return;
    }

    this.actions.run(
      this.api.disqualifyLead(this.id, this.disqualifyForm.getRawValue().reason!, lead.status),
      {
        success: this.t().leadDetail.disqualified,
        conflict: this.t().leadDetail.conflictReloaded,
        close: () => this.disqualifyOpen.set(false),
        reload: () => this.load(),
      },
    );
  }
}
