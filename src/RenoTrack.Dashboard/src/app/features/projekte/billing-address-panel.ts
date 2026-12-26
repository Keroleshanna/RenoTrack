import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

import { CUSTOMER_ADDRESS_MAX, CustomerDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { Skeleton } from '../../shared/ui/state-panels';
import { customerAddressValidator, toCorrectCustomerAddressRequest } from './customer-address-form';

/**
 * The customer's billing address (Phase 14 Slice 2b, D112), Verwaltung's alone.
 *
 * BR-5 prints it on every invoice, and a Customer converted from a website Lead has none. The address is
 * personal data and the Project detail read is open to every Inspector, so it is read from an Admin-only
 * endpoint by this panel, which an Inspector's screen never renders (D72). No warning pre-empts the
 * invoice document's own refusal (CLAUDE.md §23): the panel shows what is on file, and says so when
 * nothing is.
 */
@Component({
  selector: 'app-billing-address-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Dialog, Skeleton],
  providers: [ActionRunner],
  template: `
    <section class="rt-panel billing-address" aria-labelledby="billing-address-title">
      <header class="rt-panel__head">
        <div>
          <h2 id="billing-address-title" class="rt-subtitle">{{ t().projectDetail.billingAddress }}</h2>
          <p class="rt-panel__sub">{{ t().projectDetail.billingAddressHint }}</p>
        </div>
        @if (customer(); as customer) {
          <button
            type="button"
            class="rt-button"
            [disabled]="busy()"
            (click)="openAddressDialog()"
          >
            {{
              customer.address?.trim()
                ? t().projectDetail.editBillingAddress
                : t().projectDetail.addBillingAddress
            }}
          </button>
        }
      </header>

      @if (customer(); as customer) {
        @if (customer.address?.trim()) {
          <p class="billing-address__value">{{ customer.address }}</p>
        } @else {
          <p class="rt-caption">{{ t().projectDetail.noBillingAddress }}</p>
        }
      } @else if (customerLoadFailed()) {
        <!-- Unreadable is not the same fact as absent, so it is never shown as "no address". -->
        <p class="rt-field__error">
          {{ t().projectDetail.billingAddressLoadFailed }}
        </p>
      } @else {
        <app-skeleton [lineCount]="2" />
      }
    </section>

    <!-- D112: required, never cleared; the textarea keeps the line breaks the invoice prints. -->
    <app-dialog
      [open]="addressDialogOpen()"
      [heading]="t().projectDetail.billingAddress"
      [description]="t().projectDetail.billingAddressHint"
      (closed)="addressDialogOpen.set(false)"
    >
      <form [formGroup]="addressForm" class="stacked">
        <div class="rt-field">
          <label class="rt-field__label" for="billing-address">{{
            t().projectDetail.billingAddress
          }}</label>
          <textarea
            id="billing-address"
            class="rt-textarea"
            rows="4"
            formControlName="address"
            aria-describedby="billing-address-hint"
          ></textarea>
          <span id="billing-address-hint" class="rt-caption">
            {{ t().projectDetail.billingAddressDialogHint }}
            ({{ addressForm.controls.address.value.trim().length }} / {{ addressMax }})
          </span>
          @if (addressForm.controls.address.touched && addressForm.controls.address.errors?.['required']) {
            <span class="rt-field__error">{{ t().angebotDetail.required }}</span>
          }
          @if (addressForm.controls.address.errors?.['maxlength']) {
            <span class="rt-field__error">{{ t().projectDetail.billingAddressTooLong }}</span>
          }
        </div>
      </form>

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="addressDialogOpen.set(false)">
          {{ t().actions.cancel }}
        </button>
        <button
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="busy()"
          (click)="saveAddress()"
        >
          {{ t().actions.save }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    :host {
      display: block;
    }
    .billing-address {
      height: 100%;
    }
    /* Keeps the line breaks it was entered with, which is how the invoice prints it. */
    .billing-address__value {
      margin: 0;
      white-space: pre-line;
      overflow-wrap: break-word;
    }
  `,
})
export class BillingAddressPanel implements OnInit {
  readonly customerId = input.required<number>();

  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly errors = inject(ErrorMessages);
  private readonly notifier = inject(Notifier);

  protected readonly t = inject(I18n).t;
  protected readonly busy = this.actions.busy;

  protected readonly customer = signal<CustomerDto | null>(null);

  /** An unreadable address and an absent one are different facts, and the panel says which it is. */
  protected readonly customerLoadFailed = signal(false);
  protected readonly addressDialogOpen = signal(false);
  protected readonly addressMax = CUSTOMER_ADDRESS_MAX;

  // One free-text value, required and never cleared (D112).
  protected readonly addressForm = new FormGroup({
    address: new FormControl('', { nonNullable: true, validators: [customerAddressValidator] }),
  });

  ngOnInit(): void {
    this.load();
  }

  protected openAddressDialog(): void {
    // Starts from what is on file, so a correction edits the truth rather than retyping it.
    this.addressForm.reset({ address: this.customer()?.address ?? '' });
    this.addressDialogOpen.set(true);
  }

  protected saveAddress(): void {
    if (this.addressForm.invalid) {
      this.addressForm.markAllAsTouched();
      return;
    }

    this.actions.run(
      this.api.correctCustomerAddress(
        this.customerId(),
        toCorrectCustomerAddressRequest(this.addressForm.getRawValue().address),
      ),
      {
        success: this.t().projectDetail.billingAddressSaved,
        close: () => this.addressDialogOpen.set(false),
        reload: () => this.load(),
      },
    );
  }

  private load(): void {
    this.customerLoadFailed.set(false);

    this.api.customer(this.customerId()).subscribe({
      next: (customer) => this.customer.set(customer),
      error: (error: unknown) => {
        this.customerLoadFailed.set(true);
        this.notifier.error(this.errors.for(error));
      },
    });
  }
}
