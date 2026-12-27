import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';

import { ApiError } from '../../core/api/api-error';
import {
  DeliveryChannelDto,
  INVOICE_DESCRIPTION_MAX,
  ProjectDetailDto,
  ProjectInvoiceDto,
  } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { addDays, isoDate } from '../../core/format/calendar';
import { moneyValidators } from '../../core/forms/number-validators';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { DocumentDownload, fileNameFromContentDisposition } from '../../shared/ui/document-download';
import { Notifier } from '../../shared/ui/notifier';
import { StatusChip } from '../../shared/ui/status-chip';
import { WhatsApp, WhatsAppParcel } from '../../shared/ui/whatsapp';
import { WhatsAppButton } from '../../shared/ui/whatsapp-button';
import { MailStatus } from '../notifications/mail-status';
import { canDownloadInvoiceDocument, invoiceCapabilitiesFor } from './invoice-capabilities';
import { PaymentDialog } from './payment-dialog';
import { projectCapabilitiesFor } from './project-capabilities';
import {
  PAYMENT_TERM_DAYS,
  invoiceDescriptionValidator,
  servicePeriodValidator,
  toCreateInvoiceRequest,
} from './invoice-form';

/**
 * The Project's invoices and every action on them (Wireframes E2, E3).
 *
 * ## Why the invoice workflow lives here and not on the Rechnungen list
 *
 * `POST /api/v1/projects/{projectId}/invoices` is Project-scoped, and BR-3's *remaining balance* — the
 * one figure that tells an Admin what to invoice next — exists only in a Project's context (D82). Recording a payment
 * needs no such figure, so that one action is offered in the list as well, through the same dialog (D158).
 *
 * ## Both roles read it; only Verwaltung acts
 *
 * `PermissionMatrix.md` §5 grants an Inspector `R` on the Invoice list and `—` on every action, so the
 * action column is present only for an Admin. The endpoints refuse an Inspector regardless.
 *
 * ## The issued invoice is a file (Phase 14 Slice 3a, D113)
 *
 * Sending an invoice archives its PDF; that archive is what the row's "PDF" button downloads, for any
 * status that has one, Paid and Void included. A refused send closes its confirmation and says what to
 * check; the screen never pre-checks the address itself (CLAUDE.md §23).
 *
 * ## BR-3 warns; it does not block
 *
 * An amount above the remaining balance is accepted by the server, because extra work is real. The
 * dialog says so before the invoice exists, which is when a typing mistake is still free to correct.
 */
@Component({
  selector: 'app-project-invoices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DatePipe, ReactiveFormsModule, Dialog, MailStatus, PaymentDialog, StatusChip, WhatsAppButton],
  providers: [ActionRunner],
  templateUrl: './project-invoices.html',
  styleUrl: './project-invoices.scss',
})
export class ProjectInvoices {
  readonly project = input.required<ProjectDetailDto>();

  /** Something was written, or refused because it had already changed: the Project must be read again. */
  readonly changed = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly actions = inject(ActionRunner);
  private readonly documentDownload = inject(DocumentDownload);
  private readonly errors = inject(ErrorMessages);
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);
  private readonly whatsApp = inject(WhatsApp);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly busy = this.actions.busy;
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');
  protected readonly canInvoice = computed(
    () => projectCapabilitiesFor(this.auth.role(), this.project().status).canInvoice,
  );

  protected readonly invoiceDialogOpen = signal(false);
  protected readonly payingInvoice = signal<ProjectInvoiceDto | null>(null);
  protected readonly voidingInvoice = signal<ProjectInvoiceDto | null>(null);
  protected readonly sendingInvoice = signal<ProjectInvoiceDto | null>(null);

  /** The invoice whose PDF is being fetched, so only that row's button shows it is busy. */
  protected readonly downloadingInvoiceId = signal<number | null>(null);

  // The Admin states how much this invoice bills, what it is for and when the work
  // was done, or that it is an advance payment (D166). Never a VAT figure: the server splits the gross by the Angebot's rates (D111).
  protected readonly invoiceForm = new FormGroup(
    {
      grossAmount: new FormControl(0, { nonNullable: true, validators: moneyValidators(0.01) }),
      dueDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      description: new FormControl('', {
        nonNullable: true,
        validators: [invoiceDescriptionValidator],
      }),
      servicePeriodStart: new FormControl('', { nonNullable: true }),
      servicePeriodEnd: new FormControl('', { nonNullable: true }),
      advance: new FormControl(false, { nonNullable: true }),
    },
    { validators: [servicePeriodValidator] },
  );

  protected readonly descriptionMax = INVOICE_DESCRIPTION_MAX;

  private readonly amount = toSignal(this.invoiceForm.controls.grossAmount.valueChanges, { initialValue: 0 });
  protected readonly exceedsRemaining = computed(() => (this.amount() ?? 0) > this.project().remaining);

  protected readonly voidForm = new FormGroup({
    reason: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  // ---- Which action a given Invoice accepts (StateMachine.md §3.3) -------------------------------

  protected canSend(invoice: ProjectInvoiceDto): boolean {
    return invoiceCapabilitiesFor(this.auth.role(), invoice.status).canSend;
  }

  protected canMarkPaid(invoice: ProjectInvoiceDto): boolean {
    return invoiceCapabilitiesFor(this.auth.role(), invoice.status).canMarkPaid;
  }

  protected canOpenWhatsApp(invoice: ProjectInvoiceDto): boolean {
    return invoiceCapabilitiesFor(this.auth.role(), invoice.status).canOpenWhatsApp;
  }

  protected canVoid(invoice: ProjectInvoiceDto): boolean {
    return invoiceCapabilitiesFor(this.auth.role(), invoice.status).canVoid;
  }

  protected canDownloadDocument(invoice: ProjectInvoiceDto): boolean {
    return canDownloadInvoiceDocument(this.auth.role(), invoice.hasDocument);
  }

  // ---- Invoice workflow --------------------------------------------------------------------------

  protected openInvoiceDialog(): void {
    const remaining = this.project().remaining;

    // Pre-filled with what is left to invoice — the number the Admin most often wants, and one they
    // may freely overwrite. Never clamped: BR-3 permits exceeding it.
    // The description starts empty on purpose: what an invoice bills for is the Admin's statement,
    // and no wording is suggested for it (D111).
    this.invoiceForm.reset({
      grossAmount: Math.max(remaining, 0),
      dueDate: isoDate(addDays(new Date(), PAYMENT_TERM_DAYS)),
      description: '',
      servicePeriodStart: '',
      servicePeriodEnd: '',
      advance: false,
    });
    this.invoiceDialogOpen.set(true);
  }

  protected createInvoice(): void {
    if (this.invoiceForm.invalid) {
      this.invoiceForm.markAllAsTouched();
      return;
    }

    this.actions.run(
      this.api.createInvoice(this.project().id, toCreateInvoiceRequest(this.invoiceForm.getRawValue())),
      {
        success: this.t().projectDetail.invoiceCreated,
        close: () => this.invoiceDialogOpen.set(false),
        reload: () => this.changed.emit(),
      },
    );
  }

  protected sendInvoice(channel: DeliveryChannelDto): void {
    const { id, invoiceNumber } = this.sendingInvoice()!;
    const request = this.api.sendInvoice(id, channel);
    const byWhatsApp = channel === 'WhatsApp';

    this.actions.run(byWhatsApp ? this.whatsApp.deliver(request, () => this.whatsApp.invoice(id, invoiceNumber)) : request, {
      success: byWhatsApp ? this.t().whatsApp.invoiceReady : this.t().projectDetail.invoiceSent,
      conflict: this.t().projectDetail.sendRefused,
      close: () => this.sendingInvoice.set(null),
      reload: () => this.changed.emit(),
    });
  }

  protected parcel({ id, invoiceNumber, hasDocument }: ProjectInvoiceDto): WhatsAppParcel {
    return this.whatsApp.invoice(id, invoiceNumber, hasDocument);
  }

  /** Downloads the archived PDF (D113). */
  protected downloadDocument(invoice: ProjectInvoiceDto): void {
    this.save(invoice, this.api.invoiceDocument(invoice.id), `Rechnung-${invoice.invoiceNumber}.pdf`);
  }

  /** Downloads an ENTWURF preview of a Draft invoice. Nothing is issued or stored. */
  protected downloadPreview(invoice: ProjectInvoiceDto): void {
    this.save(
      invoice,
      this.api.invoicePreview(invoice.id),
      `Rechnung-${invoice.invoiceNumber}-Entwurf.pdf`,
      this.t().projectDetail.previewRefused,
    );
  }

  protected openVoid(invoice: ProjectInvoiceDto): void {
    this.voidForm.reset({ reason: '' });
    this.voidingInvoice.set(invoice);
  }

  protected voidInvoice(): void {
    if (this.voidForm.invalid) {
      this.voidForm.markAllAsTouched();
      return;
    }

    this.actions.run(
      this.api.voidInvoice(this.voidingInvoice()!.id, this.voidForm.getRawValue().reason.trim()),
      {
        success: this.t().projectDetail.invoiceVoided,
        close: () => this.voidingInvoice.set(null),
        reload: () => this.changed.emit(),
      },
    );
  }

  /** The file name is the server's; `fallback` only covers a header the browser could not read. */
  private save(
    invoice: ProjectInvoiceDto,
    request: Observable<HttpResponse<Blob>>,
    fallback: string,
    refused?: string,
  ): void {
    this.downloadingInvoiceId.set(invoice.id);

    request.subscribe({
      next: (response) => {
        this.downloadingInvoiceId.set(null);
        if (!response.body) {
          this.notifier.error(this.t().projectDetail.documentDownloadFailed);
          return;
        }
        this.documentDownload.save(
          response.body,
          fileNameFromContentDisposition(response.headers.get('Content-Disposition'), fallback),
        );
      },
      error: (error: unknown) => {
        this.downloadingInvoiceId.set(null);
        this.notifier.error(this.downloadError(error, refused));
      },
    });
  }

  private downloadError(error: unknown, refused?: string): string {
    const kind = error instanceof ApiError ? error.kind : 'server';
    if (kind === 'conflict' && refused) {
      return refused;
    }
    return kind === 'server' || kind === 'conflict' || kind === 'notFound'
      ? this.t().projectDetail.documentDownloadFailed
      : this.errors.for(error);
  }
}
