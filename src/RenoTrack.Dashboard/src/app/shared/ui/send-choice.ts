import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import { DeliveryChannelDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { ConfirmButton } from './confirm-button';

/** "Per E-Mail" or "Per WhatsApp": how a quote or an invoice goes to the customer (D163). */
@Component({
  selector: 'app-send-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmButton],
  template: `
    @if (blocker(); as reason) {
      <app-confirm-button [label]="reason" question="" [disabled]="true" />
    } @else {
      <app-confirm-button
        [label]="emailBlocker() ?? t().whatsApp.byEmail"
        [question]="question('byEmailConfirm')"
        [look]="emailBlocker() ? 'plain' : 'main'"
        [about]="about()"
        [disabled]="emailBlocker() !== null"
        [busy]="busy()"
        (confirmed)="chosen.emit('Email')"
      />
      <app-confirm-button
        [label]="t().whatsApp.byWhatsApp"
        [question]="question('byWhatsAppConfirm')"
        [look]="emailBlocker() ? 'main' : 'plain'"
        [about]="about()"
        [busy]="busy()"
        (confirmed)="chosen.emit('WhatsApp')"
      />
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class SendChoice {
  /** What is sent, for example "6.247,50 €", and to whom. Both are said before anything happens. */
  readonly amount = input.required<string>();
  readonly customer = input.required<string>();
  /** Why it cannot be sent at all yet. */
  readonly blocker = input<string | null>(null);
  /** Why it cannot go by email. WhatsApp stays open then. */
  readonly emailBlocker = input<string | null>(null);
  readonly about = input<unknown>(null);
  readonly busy = input(false);
  readonly chosen = output<DeliveryChannelDto>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;

  protected question(kind: 'byEmailConfirm' | 'byWhatsAppConfirm'): string {
    return this.i18n.format(this.t().whatsApp[kind], this.amount(), this.customer());
  }
}
