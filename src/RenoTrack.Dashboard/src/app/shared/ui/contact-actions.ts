import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { I18n } from '../../core/i18n/i18n';
import { Icon } from './icons';

/**
 * Makes a customer's contact details actionable, wherever they appear.
 *
 * ## Why this is one component rather than a link in each template
 *
 * An address, a phone number and an email address show up on the Lead list, the Lead detail, the
 * on-site screen, the schedule and the Project detail. Every one of them is a thing the user wants
 * to *act on* — navigate to, ring, message, write to — and copying that markup into five templates
 * is how four of them end up subtly different and the fifth gets forgotten.
 *
 * ## Why these targets
 *
 * - **Address → a maps URL.** `google.com/maps/search/?api=1&query=…` is the documented,
 *   platform-neutral form: on a phone the OS hands it to the installed maps app, on a desktop it
 *   opens in the browser. A `geo:` URI would be the purer choice but desktop browsers do nothing
 *   with it, and this screen is used on both.
 * - **Phone → `tel:` and WhatsApp.** `tel:` is what a phone dials. WhatsApp goes through
 *   `wa.me/<digits>`, which needs the number in international form with no punctuation — see
 *   {@link whatsAppNumber}, which is where the real work is.
 * - **Email → `mailto:`.** The application sends its own transactional mail through the backend
 *   (FR-9); this is a person writing to a person, which belongs in their own mail client where the
 *   reply will land.
 *
 * Every link opens in a new tab (`rel="noopener"`), because losing an in-progress quote to a
 * navigation is a far worse outcome than an extra tab.
 */
@Component({
  selector: 'app-contact-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <div class="contact" [class.contact--compact]="compact()">
      @if (phone(); as phoneNumber) {
        <a class="contact__action" [href]="'tel:' + phoneNumber" [attr.aria-label]="t().contact.call">
          <app-icon name="phone" /> @if (!compact()) { {{ t().contact.call }} }
        </a>

        @if (whatsAppHref(); as href) {
          <a
            class="contact__action"
            [href]="href"
            target="_blank"
            rel="noopener"
            [attr.aria-label]="t().contact.whatsApp"
          >
            <app-icon name="chat" /> @if (!compact()) { {{ t().contact.whatsApp }} }
          </a>
        }
      }

      @if (email(); as address) {
        <a
          class="contact__action"
          [href]="'mailto:' + address"
          [attr.aria-label]="t().contact.email"
        >
          <app-icon name="mail" /> @if (!compact()) { {{ t().contact.email }} }
        </a>
      }

      @if (mapsHref(); as href) {
        <a
          class="contact__action"
          [href]="href"
          target="_blank"
          rel="noopener"
          [attr.aria-label]="t().contact.route"
        >
          <app-icon name="pin" /> @if (!compact()) { {{ t().contact.route }} }
        </a>
      }
    </div>
  `,
  styles: `
    .contact {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-2);
      margin-top: var(--rt-space-3);
    }
    .contact__action {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 18px;
      border-radius: var(--rt-radius-pill);
      background: var(--rt-button, var(--rt-surface));
      color: var(--rt-ink);
      font-size: 16px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
      --icon-size: 20px;
    }
    .contact--compact {
      flex-wrap: nowrap;
      margin: 0;
    }
    .contact--compact .contact__action {
      justify-content: center;
      width: var(--contact-size, 54px);
      height: var(--contact-size, 54px);
      padding: 0;
      --icon-size: calc(var(--contact-size, 54px) * 0.44);
    }
    @media (max-width: 599px) {
      .contact--compact {
        gap: 6px;
      }
      .contact--compact .contact__action {
        width: 48px;
        height: 48px;
      }
    }
    .contact__action:hover {
      background: var(--rt-day);
      text-decoration: none;
    }
  `,
})
export class ContactActions {
  readonly phone = input<string | null>(null);
  readonly email = input<string | null>(null);
  readonly address = input<string | null>(null);
  /** Round buttons with the picture alone, for the head of a customer's sheet. */
  readonly compact = input(false);

  protected readonly t = inject(I18n).t;

  protected readonly mapsHref = computed(() => {
    const address = this.address()?.trim();
    return address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : null;
  });

  protected readonly whatsAppHref = computed(() => {
    const number = whatsAppNumber(this.phone());
    return number ? `https://wa.me/${number}` : null;
  });
}

/**
 * A phone number in the digits-only international form `wa.me` requires, or `null` if it cannot be
 * derived confidently.
 *
 * **The guessing is deliberately limited.** `wa.me` takes a country code and no punctuation, and
 * the Leads in this system are German — so `0176 …` (a national trunk prefix) becomes `49176 …`,
 * and `+49 …` simply loses its punctuation. Anything else is returned as-is when it is already
 * plausibly international, and refused otherwise.
 *
 * Refusing is the important part: a wrong number here does not fail visibly, it opens a chat with
 * *somebody else*. Returning `null` hides the WhatsApp action for that contact and leaves the plain
 * call link, which is the honest outcome — the office can still ring them.
 */
export function whatsAppNumber(phone: string | null | undefined): string | null {
  if (!phone) {
    return null;
  }

  // "+49 (0)151 …" writes the trunk zero in brackets precisely because it is left out from abroad.
  const trimmed = phone.trim().replace(/^(\+|00)([\d\s]*?)\(0\)/, '$1$2');
  const digits = trimmed.replace(/\D/g, '');

  if (digits.length < 6) {
    return null;
  }

  // Already international, written with a +.
  if (trimmed.startsWith('+')) {
    return digits;
  }

  // German national form: a single leading 0 is the trunk prefix and is replaced by the country
  // code. `00` is the international prefix, so those digits are already a full number.
  if (digits.startsWith('00')) {
    return digits.slice(2);
  }

  if (digits.startsWith('0')) {
    return `49${digits.slice(1)}`;
  }

  // No prefix at all: guessing a country would be inventing one.
  return null;
}
