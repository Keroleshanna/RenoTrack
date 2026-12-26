import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, switchMap } from 'rxjs';

import { NotificationDeliveryDto, NotificationTypeDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Notifier } from '../../shared/ui/notifier';

const CUSTOMER_MAILS: readonly NotificationTypeDto[] = ['AngebotReady', 'InvoiceReady'];

/**
 * Whether the customer was sent this Angebot or invoice by email, beside the document itself (D161).
 *
 * **"Gesendet" is all the system knows**: the mail server accepted the message. What happens after that,
 * a slow delivery or a full mailbox, is reported to the sender's own mailbox and never to this screen.
 *
 * Admin only, as the endpoint is (`PermissionMatrix.md` §9): an Inspector's screen never asks.
 */
@Component({
  selector: 'app-mail-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  providers: [ActionRunner],
  template: `
    @if (delivery(); as mail) {
      @if (mail.status === 'Sent') {
        <p class="rt-caption mail" [title]="t().mailStatus.sentHint">
          <span class="ok" aria-hidden="true">✓</span>
          {{ t().mailStatus.sent }} <span class="rt-when">{{ mail.sentAt | date: t().formats.dateTime : undefined : locale() }}</span>
          @if (mail.recipient) {
            <span class="to">{{ mail.recipient }}</span>
          }
        </p>
      } @else {
        <p class="mail mail--open">
          <strong>{{ mail.status === 'Failed' ? t().mailStatus.failed : t().mailStatus.open }}</strong>
          <button type="button" class="rt-button rt-button--small" [disabled]="busy()" (click)="retry(mail)">
            {{ t().notifications.retry }}
          </button>
        </p>
      }
    }
  `,
  styles: `
    .mail {
      margin: 6px 0 0;
      overflow-wrap: anywhere;
    }
    .ok {
      color: var(--rt-road);
      font-weight: 800;
    }
    .to {
      display: block;
    }
    .mail--open {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      color: var(--rt-error);
      font-size: 15px;
    }
  `,
})
export class MailStatus {
  readonly entityType = input.required<'Angebot' | 'Invoice'>();
  readonly entityId = input.required<number>();
  /** The document's own state. When it changes, an email may have been sent. */
  readonly state = input.required<string>();

  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly actions = inject(ActionRunner);
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly busy = this.actions.busy;
  protected readonly delivery = signal<NotificationDeliveryDto | null>(null);

  private readonly document = computed(() => ({ type: this.entityType(), id: this.entityId(), state: this.state() }));

  constructor() {
    toObservable(this.document)
      .pipe(
        // An addition to the page, not a part of it: without an answer the line is simply not there.
        switchMap(({ type, id }) =>
          this.auth.role() === 'admin'
            ? this.api
                .notificationDeliveries({ entityType: type, entityId: id, page: 1, pageSize: 25 })
                .pipe(catchError(() => EMPTY))
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((page) =>
        // Newest first, and only the email to the customer: an Angebot has internal ones as well.
        this.delivery.set(page.items.find((mail) => CUSTOMER_MAILS.includes(mail.notificationType)) ?? null),
      );
  }

  /** Sends the email again and nothing else (D70). A second failure is an answer, not an error. */
  protected retry(mail: NotificationDeliveryDto): void {
    this.actions.run(this.api.retryNotificationDelivery(mail.id), {
      done: (updated) => {
        this.delivery.set(updated);
        if (updated.status === 'Sent') {
          this.notifier.success(this.t().notifications.retrySent);
        } else {
          this.notifier.error(this.t().notifications.retryFailed);
        }
      },
    });
  }
}
