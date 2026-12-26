import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { PayableInvoice, PaymentForm } from './payment-form';

/**
 * {@link PaymentForm} in a dialog, for the project and the list of invoices (**D158**).
 *
 * It repeats number, customer and amount, because in a list the wrong row is one line away.
 */
@Component({
  selector: 'app-payment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, Dialog, PaymentForm],
  template: `
    <app-dialog
      [open]="invoice() !== null"
      [heading]="t().projectDetail.markPaid"
      [description]="t().projectDetail.markPaidHint"
      (closed)="closed.emit()"
    >
      @if (invoice(); as invoice) {
        <p class="which">
          <strong>{{ invoice.invoiceNumber }}</strong>
          @if (invoice.customerName) {
            <span>{{ invoice.customerName }}</span>
          }
          <strong class="which__amount">
            {{ invoice.grossAmount | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
          </strong>
        </p>
        <app-payment-form [invoice]="invoice" (finished)="closed.emit(); changed.emit()" />
      }

      <button dialogActions type="button" class="rt-button" (click)="closed.emit()">{{ t().actions.cancel }}</button>
    </app-dialog>
  `,
  styles: `
    .which {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-1) var(--rt-space-3);
      margin: 0;
      padding: var(--rt-space-3) var(--rt-space-4);
      background: var(--rt-note);
      border-radius: var(--rt-radius-md);
      overflow-wrap: anywhere;
    }
    .which__amount {
      margin-left: auto;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class PaymentDialog {
  /** The invoice being paid; null keeps the dialog closed. */
  readonly invoice = input.required<PayableInvoice | null>();
  readonly closed = output<void>();
  /** Paid, or refused because it moved on: either way the page is out of date. */
  readonly changed = output<void>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
}
