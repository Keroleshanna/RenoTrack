import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { PAYMENT_METHODS, PaymentMethodDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';

/** What has to be on screen to be sure this is the invoice the bank statement means. */
export interface PayableInvoice {
  readonly id: number;
  readonly invoiceNumber: string;
  readonly grossAmount: number;
  readonly customerName?: string;
}

/**
 * Records that an invoice was paid in full (Wireframe E3), from the project and from the list of
 * invoices alike (**D158**). No amount field: only the full amount can be recorded.
 *
 * It repeats number, customer and amount, because in a list the wrong row is one line away, and a
 * payment cannot be taken back.
 */
@Component({
  selector: 'app-payment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, ReactiveFormsModule, Dialog],
  providers: [ActionRunner],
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
      }

      <form [formGroup]="form" class="form">
        <div class="rt-field">
          <label class="rt-field__label" for="paid-at">{{ t().projectDetail.paidAt }}</label>
          <input id="paid-at" class="rt-input" type="date" formControlName="paidAt" />
          @if (form.controls.paidAt.touched && form.controls.paidAt.invalid) {
            <span class="rt-field__error">{{ t().angebotDetail.required }}</span>
          }
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="paid-method">{{ t().projectDetail.method }}</label>
          <select id="paid-method" class="rt-select" formControlName="method">
            @for (method of methods; track method) {
              <option [value]="method">{{ t().paymentMethod[method] }}</option>
            }
          </select>
        </div>
      </form>

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="closed.emit()">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--primary" [disabled]="busy()" (click)="record()">
          {{ t().actions.confirm }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .which {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-1) var(--rt-space-3);
      margin: 0 0 var(--rt-space-4);
      padding: var(--rt-space-3) var(--rt-space-4);
      background: var(--rt-surface-sunken);
      border-radius: var(--rt-radius-md);
      overflow-wrap: anywhere;
    }
    .which__amount {
      margin-left: auto;
      font-variant-numeric: tabular-nums;
    }
    .form {
      display: grid;
      gap: var(--rt-space-4);
    }
  `,
})
export class PaymentDialog {
  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly i18n = inject(I18n);

  /** The invoice being paid; null keeps the dialog closed. */
  readonly invoice = input.required<PayableInvoice | null>();
  readonly closed = output<void>();
  /** Paid, or refused because it moved on: either way the page is out of date. */
  readonly changed = output<void>();

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly busy = this.actions.busy;
  protected readonly methods = PAYMENT_METHODS;

  protected readonly form = new FormGroup({
    paidAt: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    method: new FormControl<PaymentMethodDto>('BankTransfer', { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (this.invoice()) {
        untracked(() => this.form.reset({ paidAt: isoDate(new Date()), method: 'BankTransfer' }));
      }
    });
  }

  protected record(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { paidAt, method } = this.form.getRawValue();
    this.actions.run(this.api.markInvoicePaid(this.invoice()!.id, paidAt, method), {
      success: this.t().projectDetail.invoicePaid,
      close: () => this.closed.emit(),
      reload: () => this.changed.emit(),
    });
  }
}
