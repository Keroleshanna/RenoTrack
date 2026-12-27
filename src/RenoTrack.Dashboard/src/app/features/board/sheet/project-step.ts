import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { switchMap, tap } from 'rxjs';

import { DeliveryChannelDto, INVOICE_DESCRIPTION_MAX, ProjectInvoiceDto } from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { Auth } from '../../../core/auth/auth';
import { addDays, isoDate } from '../../../core/format/calendar';
import { decimalText, hasCentsAtMost, parseDecimal } from '../../../core/format/decimal';
import { I18n } from '../../../core/i18n/i18n';
import { ActionRunner } from '../../../shared/ui/action-runner';
import { ConfirmButton } from '../../../shared/ui/confirm-button';
import { Icon } from '../../../shared/ui/icons';
import { Notifier } from '../../../shared/ui/notifier';
import { SendChoice } from '../../../shared/ui/send-choice';
import { WhatsApp } from '../../../shared/ui/whatsapp';
import {
  PAYMENT_TERM_DAYS,
  invoiceDescriptionValidator,
  servicePeriodValidator,
  toCreateInvoiceRequest,
} from '../../projekte/invoice-form';
import { projectCapabilitiesFor } from '../../projekte/project-capabilities';
import { BoardText } from '../board-text';
import { ContactGap } from './contact-gap';
import { SheetData } from './sheet-data';

const SHARES = [30, 50] as const;

/** The site: it is created from an accepted quote, invoiced in parts, and finished. */
@Component({
  selector: 'app-project-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ConfirmButton, ContactGap, Icon, SendChoice],
  providers: [ActionRunner],
  templateUrl: './project-step.html',
  styleUrl: './project-step.scss',
})
export class ProjectStep {
  readonly data = input.required<SheetData>();
  readonly finished = output<void>();
  /** An invoice of this site, to be opened in its place. */
  readonly invoiceOpened = output<ProjectInvoiceDto>();

  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly actions = inject(ActionRunner);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly whatsApp = inject(WhatsApp);
  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly descriptionMax = INVOICE_DESCRIPTION_MAX;
  protected readonly gap = viewChild(ContactGap);

  protected readonly angebot = computed(() => this.data().angebot);
  protected readonly project = computed(() => this.data().project);
  protected readonly can = computed(() => projectCapabilitiesFor(this.auth.role(), this.project()?.status ?? 'Completed'));

  protected readonly openInvoices = computed(
    () => this.project()?.invoices.filter(({ status }) => status !== 'Paid' && status !== 'Void') ?? [],
  );
  /** Nothing left to invoice and nothing left to be paid. The server checks it again (FR-8.6). */
  protected readonly settled = computed(() => (this.project()?.remaining ?? 1) <= 0 && !this.openInvoices().length);

  /** How much is invoiced, drawn from two figures of the server's. */
  protected readonly percent = computed(() => {
    const project = this.project();
    return project?.agreedTotal ? Math.min(100, (project.alreadyInvoiced / project.agreedTotal) * 100) : 0;
  });

  /** Shares of what was agreed, not of what is left. One that is larger than the rest is not offered. */
  protected readonly shares = computed(() => {
    const { agreedTotal, remaining } = this.project()!;
    return [
      ...SHARES.map((percent) => ({
        label: `${percent} %`,
        amount: Math.round(agreedTotal * percent) / 100,
      })).filter(({ amount }) => amount > 0 && amount < remaining),
      ...(remaining > 0 ? [{ label: this.t().sheet.rest, amount: remaining }] : []),
    ];
  });

  protected readonly form = new FormGroup(
    {
      amount: new FormControl('', { nonNullable: true }),
      // Empty on purpose: what an invoice bills for is the Admin's statement (D111).
      description: new FormControl('', { nonNullable: true, validators: [invoiceDescriptionValidator] }),
      dueDate: new FormControl(isoDate(addDays(new Date(), PAYMENT_TERM_DAYS)), {
        nonNullable: true,
        validators: [Validators.required],
      }),
      servicePeriodStart: new FormControl('', { nonNullable: true }),
      servicePeriodEnd: new FormControl('', { nonNullable: true }),
      advance: new FormControl(false, { nonNullable: true }),
    },
    { validators: [servicePeriodValidator] },
  );

  /** What is typed, as a signal: the button's words and the warning follow it. */
  protected readonly typed = signal(this.form.getRawValue());
  protected readonly amount = computed(() => parseDecimal(this.typed().amount));
  private readonly amountValid = computed(() => {
    const amount = this.amount();
    return amount !== null && amount > 0 && hasCentsAtMost(amount);
  });
  protected readonly tooMuch = computed(() => (this.amount() ?? 0) > this.project()!.remaining);

  /** What the button waits for, in the order of the fields. */
  protected readonly blocker = computed(() => {
    const t = this.t();
    const { description, dueDate } = this.typed();
    if (!this.typed().amount.trim()) return t.sheet.chooseAmount;
    if (!this.amountValid()) return t.projectDetail.amountInvalid;
    if (!description.trim()) return this.i18n.format(t.sheet.missingValue, t.sheet.text);
    if (!dueDate) return this.i18n.format(t.sheet.missingValue, t.sheet.due);
    if (this.form.errors?.['servicePeriodMissing']) return t.projectDetail.servicePeriodMissing;
    if (this.form.invalid) return t.sheet.checkFields;
    return this.gap()?.blocker() ?? null;
  });

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.typed.set(this.form.getRawValue()));
  }

  protected choose(amount: number): void {
    this.form.controls.amount.setValue(decimalText(amount));
  }

  protected create(): void {
    const request = this.gap()!
      .save()
      .pipe(switchMap(() => this.api.convertAngebotToProject(this.angebot()!.id)));

    this.actions.run(request, {
      success: this.t().angebotDetail.converted,
      close: () => this.finished.emit(),
      conflict: this.t().angebotDetail.conflictReloaded,
    });
  }

  /**
   * Creates the invoice and sends it. When only the sending fails, the invoice exists and is a draft on
   * the board; the sheet closes, so that a second press cannot create a second one.
   */
  protected send(channel: DeliveryChannelDto): void {
    const { amount, ...fields } = this.form.getRawValue();
    let created = false;

    const request = this.gap()!
      .save()
      .pipe(
        switchMap(() =>
          this.api.createInvoice(
            this.project()!.id,
            toCreateInvoiceRequest({ ...fields, grossAmount: parseDecimal(amount)! }),
          ),
        ),
        tap(() => (created = true)),
        switchMap(({ id }) => this.api.sendInvoice(id, channel)),
      );

    const byWhatsApp = channel === 'WhatsApp';
    const delivery = byWhatsApp
      ? this.whatsApp.deliver(request, ({ id, invoiceNumber }) => this.whatsApp.invoice(id, invoiceNumber))
      : request;

    this.actions.run(delivery, {
      success: byWhatsApp ? this.t().whatsApp.invoiceReady : this.t().projectDetail.invoiceSent,
      close: () => this.finished.emit(),
      refused: () => {
        if (created) {
          this.notifier.error(this.t().sheet.createdNotSent);
          this.finished.emit();
        }
        return created;
      },
    });
  }

  protected complete(): void {
    const { id } = this.project()!;
    this.actions.run(this.api.completeProject(id), {
      success: this.t().projectDetail.completed,
      close: () => this.finished.emit(),
      refused: (error) => {
        // Completing it all the same takes a written reason, and that is asked on the project's page.
        if (error.code === 'ProjectNotReadyToComplete') {
          void this.router.navigate(['/projekte', id]);
        }
        return false;
      },
    });
  }
}
