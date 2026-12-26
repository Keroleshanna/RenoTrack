import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';

import { PAYMENT_METHODS, PaymentMethodDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { ConfirmButton } from '../../shared/ui/confirm-button';
import { BoardText } from '../board/board-text';

/** What has to be on screen to be sure this is the invoice the bank statement means. */
export interface PayableInvoice {
  readonly id: number;
  readonly invoiceNumber: string;
  readonly grossAmount: number;
  readonly customerName?: string;
}

/**
 * Records that an invoice was paid in full (Wireframe E3). The one implementation behind the board's
 * sheet, the project and the list of invoices (**D158**, D162). No amount field: only the full amount can
 * be recorded, and the button names it, because a payment cannot be taken back.
 */
@Component({
  selector: 'app-payment-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmButton],
  providers: [ActionRunner],
  template: `
    <div class="rt-step">
      <div>
        <p class="rt-step__label" id="paid-how">{{ t().sheet.paidHow }}</p>
        <div class="rt-chips" role="group" aria-labelledby="paid-how">
          @for (option of methods; track option) {
            <button type="button" class="rt-chip" [class.rt-chip--chosen]="method() === option" [attr.aria-pressed]="method() === option" (click)="method.set(option)">
              {{ t().paymentMethod[option] }}
            </button>
          }
        </div>
      </div>
      <label>
        <span class="rt-step__label when">{{ t().sheet.paidWhen }}</span>
        <input type="date" class="rt-input rt-input--pill" [value]="paidAt()" (input)="paidAt.set($any($event.target).value)" />
      </label>
      <div class="rt-step__buttons">
        <app-confirm-button
          [label]="t().sheet.paid"
          [question]="i18n.format(t().sheet.paidConfirm, amount())"
          [disabled]="!paidAt()"
          [busy]="actions.busy()"
          [about]="method() + paidAt()"
          (confirmed)="record()"
        />
      </div>
    </div>
  `,
  styles: `
    .when {
      display: block;
    }
  `,
})
export class PaymentForm {
  readonly invoice = input.required<PayableInvoice>();
  /** Paid, or refused because it moved on: either way what is on screen is out of date. */
  readonly finished = output<void>();

  private readonly api = inject(RenoTrackApi);
  protected readonly actions = inject(ActionRunner);
  protected readonly i18n = inject(I18n);
  private readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;

  protected readonly methods = PAYMENT_METHODS;
  protected readonly method = signal<PaymentMethodDto>('BankTransfer');
  protected readonly paidAt = signal(isoDate(new Date()));
  protected readonly amount = computed(() => this.text.money(this.invoice().grossAmount));

  protected record(): void {
    this.actions.run(this.api.markInvoicePaid(this.invoice().id, this.paidAt(), this.method()), {
      success: this.t().projectDetail.invoicePaid,
      close: () => this.finished.emit(),
    });
  }
}
