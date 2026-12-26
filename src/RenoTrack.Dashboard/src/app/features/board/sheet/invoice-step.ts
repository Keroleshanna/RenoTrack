import { ChangeDetectionStrategy, Component, computed, inject, input, output, viewChild } from '@angular/core';
import { switchMap } from 'rxjs';

import { DeliveryChannelDto } from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { Auth } from '../../../core/auth/auth';
import { I18n } from '../../../core/i18n/i18n';
import { ActionRunner } from '../../../shared/ui/action-runner';
import { PdfButton } from '../../../shared/ui/pdf-button';
import { SendChoice } from '../../../shared/ui/send-choice';
import { WhatsApp } from '../../../shared/ui/whatsapp';
import { WhatsAppButton } from '../../../shared/ui/whatsapp-button';
import { MailStatus } from '../../notifications/mail-status';
import { canDownloadInvoiceDocument, invoiceCapabilitiesFor } from '../../projekte/invoice-capabilities';
import { PaymentForm } from '../../projekte/payment-form';
import { BoardText } from '../board-text';
import { ContactGap } from './contact-gap';
import { SheetData } from './sheet-data';

/** One invoice: a draft is sent, a sent one is paid. */
@Component({
  selector: 'app-invoice-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ContactGap, MailStatus, PaymentForm, PdfButton, SendChoice, WhatsAppButton],
  providers: [ActionRunner],
  template: `
    <div class="rt-step">
      <section class="what">
        <div class="what__text">
          <span class="rt-muted">{{ invoice().invoiceNumber }}</span>
          <span class="what__description">{{ invoice().description }}</span>
          <span>{{ t().sheet.due }} {{ text.date(invoice().dueDate) }}</span>
        </div>
        <strong class="what__amount">{{ amount() }}</strong>
        @if (can().canSend) {
          <app-pdf-button [source]="preview()" [name]="'Rechnung-' + invoice().invoiceNumber + '-Entwurf'" />
        } @else if (hasDocument()) {
          <app-pdf-button [source]="document()" [name]="'Rechnung-' + invoice().invoiceNumber" />
        }
      </section>

      @if (can().canSend) {
        <app-contact-gap #contact for="invoice" [lead]="data().lead" [customer]="data().customer" />
        <div class="rt-step__buttons">
          <app-send-choice
            [amount]="amount()"
            [customer]="data().lead.name"
            [blocker]="contact.blocker()"
            [emailBlocker]="data().customer?.hasEmail === false ? t().whatsApp.noEmail : null"
            [busy]="actions.busy()"
            (chosen)="send($event)"
          />
        </div>
        <p class="rt-step__hint">{{ t().sheet.invoiceMail }}</p>
      } @else {
        <app-mail-status entityType="Invoice" [entityId]="invoice().id" [state]="invoice().status" />
        @if (can().canOpenWhatsApp) {
          <app-whatsapp-button [parcel]="parcel()" />
        }
        @if (can().canMarkPaid) {
          <app-payment-form [invoice]="invoice()" (finished)="finished.emit()" />
        }
      }
    </div>
  `,
  styles: `
    .what {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 24px;
    }
    .what__text {
      display: flex;
      flex: 1 1 260px;
      flex-direction: column;
      min-width: 0;
      font-weight: 600;
    }
    .what__description {
      font-size: 18px;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .what__amount {
      font-size: 34px;
      font-weight: 800;
      line-height: 1.15;
    }
  `,
})
export class InvoiceStep {
  readonly data = input.required<SheetData>();
  readonly finished = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly role = inject(Auth).role;
  private readonly whatsApp = inject(WhatsApp);
  protected readonly actions = inject(ActionRunner);
  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;
  protected readonly gap = viewChild(ContactGap);

  protected readonly invoice = computed(() => this.data().invoice!);
  protected readonly can = computed(() => invoiceCapabilitiesFor(this.role(), this.invoice().status));
  protected readonly hasDocument = computed(() => canDownloadInvoiceDocument(this.role(), this.invoice().hasDocument));
  protected readonly amount = computed(() => this.text.money(this.invoice().grossAmount));
  protected readonly preview = computed(() => this.api.invoicePreview(this.invoice().id));
  protected readonly document = computed(() => this.api.invoiceDocument(this.invoice().id));

  protected readonly parcel = computed(() => {
    const { id, invoiceNumber, hasDocument } = this.invoice();
    return this.whatsApp.invoice(id, invoiceNumber, hasDocument);
  });

  protected send(channel: DeliveryChannelDto): void {
    const request = this.gap()!
      .save()
      .pipe(switchMap(() => this.api.sendInvoice(this.invoice().id, channel)));

    const byWhatsApp = channel === 'WhatsApp';

    this.actions.run(byWhatsApp ? this.whatsApp.deliver(request, ({ id, invoiceNumber }) => this.whatsApp.invoice(id, invoiceNumber)) : request, {
      success: byWhatsApp ? this.t().whatsApp.invoiceReady : this.t().projectDetail.invoiceSent,
      conflict: this.t().projectDetail.sendRefused,
      close: () => this.finished.emit(),
    });
  }
}
