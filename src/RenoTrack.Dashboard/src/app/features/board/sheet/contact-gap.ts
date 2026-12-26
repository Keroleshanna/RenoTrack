import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';

import { CUSTOMER_ADDRESS_MAX, CustomerDto, LeadDto } from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { I18n } from '../../../core/i18n/i18n';

type Contact = 'phone' | 'email' | 'address';

/**
 * What each step asks for. The server has the last word; this only asks before it refuses. A quote without
 * an email address can still go out by WhatsApp (D163).
 */
const NEEDS: Readonly<Record<'quote' | 'project' | 'invoice', readonly Contact[]>> = {
  quote: ['email'],
  project: ['phone'],
  invoice: ['address'],
};

/** Shape only, as the server checks it. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Asks for the contact data a step cannot do without, right where it blocks (D162).
 *
 * It is asked before the step's first request, not after a refusal: an invoice that was created and could
 * not be sent would already have used up its number.
 */
@Component({
  selector: 'app-contact-gap',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (missing().length) {
      <div class="gap" role="group" [attr.aria-label]="t().sheet.missing">
        <p class="hint">{{ t().sheet.missingFor[for()] }}</p>
        @for (field of missing(); track field) {
          <div class="rt-field">
            <label class="rt-field__label" [for]="'gap-' + field">{{ label(field) }}</label>
            @if (field === 'address') {
              <textarea
                [id]="'gap-' + field"
                class="rt-textarea"
                rows="3"
                [attr.maxlength]="addressMax"
                [value]="typed().address"
                (input)="type(field, $event)"
              ></textarea>
            } @else {
              <input
                [id]="'gap-' + field"
                class="rt-input"
                [type]="field === 'email' ? 'email' : 'tel'"
                autocomplete="off"
                [value]="typed()[field]"
                (input)="type(field, $event)"
              />
            }
          </div>
        }
      </div>
    }
  `,
  styles: `
    .gap {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px 16px;
      padding: 18px 20px;
      border-radius: 24px;
      background: var(--rt-yours-soft);
    }
    .hint {
      grid-column: 1 / -1;
      margin: 0;
      font-weight: 700;
    }
  `,
})
export class ContactGap {
  readonly for = input.required<keyof typeof NEEDS>();
  readonly lead = input.required<LeadDto>();
  readonly customer = input<CustomerDto | null>(null);

  private readonly api = inject(RenoTrackApi);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly addressMax = CUSTOMER_ADDRESS_MAX;
  protected readonly typed = signal<Readonly<Record<Contact, string>>>({ phone: '', email: '', address: '' });

  readonly missing = computed(() =>
    NEEDS[this.for()].filter((field) => !(field === 'address' ? this.customer()?.address : this.lead()[field])),
  );

  /** The first thing still to be typed, worded for the button: "E-Mail fehlt". Null when nothing is. */
  readonly blocker = computed(() => {
    const field = this.missing().find((name) => !this.given(name));
    return field ? this.i18n.format(this.t().sheet.missingValue, this.label(field)) : null;
  });

  constructor() {
    effect(() => {
      this.lead();
      // The enquiry's address is a suggestion: the invoice's own is stored apart from it (D112).
      untracked(() => this.typed.set({ phone: '', email: '', address: this.lead().address ?? '' }));
    });
  }

  /** Saves what was typed, and nothing where nothing usable was. Every other contact field goes back exactly as it was read. */
  save(): Observable<unknown> {
    const missing = this.missing().filter((field) => this.given(field));
    const typed = this.typed();
    const { id, name, phone, email, address } = this.lead();
    const customer = this.customer();
    const requests: Observable<unknown>[] = [];

    if (missing.includes('phone') || missing.includes('email')) {
      requests.push(
        this.api.updateLeadContactDetails(id, {
          name,
          phone: phone ?? (typed.phone.trim() || null),
          email: email ?? (typed.email.trim() || null),
          address,
        }),
      );
    }
    if (missing.includes('address') && customer) {
      requests.push(this.api.correctCustomerAddress(customer.id, { address: typed.address.trim() }));
    }
    return requests.length ? forkJoin(requests) : of(null);
  }

  protected label(field: Contact): string {
    return field === 'address' ? this.t().sheet.billingAddress : this.t().leadDetail[field];
  }

  protected type(field: Contact, event: Event): void {
    const { value } = event.target as HTMLInputElement | HTMLTextAreaElement;
    this.typed.update((typed) => ({ ...typed, [field]: value }));
  }

  private given(field: Contact): boolean {
    const value = this.typed()[field].trim();
    return field === 'email' ? EMAIL.test(value) : value.length > 0;
  }
}
