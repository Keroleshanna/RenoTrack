import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, concat, defer, ignoreElements, of, switchMap, tap, throwError } from 'rxjs';

import { WhatsAppMessageDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { whatsAppNumber } from './contact-actions';
import { Notifier } from './notifier';

/**
 * Hands a finished message to WhatsApp, where the user presses "send" themselves (D163).
 *
 * The window is opened at once and filled later: a browser opens one only while it handles a click, and
 * the message is known only after the server has answered.
 */
@Injectable({ providedIn: 'root' })
export class WhatsApp {
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);

  /** Opens the message of a document that the customer already has a link for. */
  open(message: Observable<WhatsAppMessageDto>): Observable<WhatsAppMessageDto> {
    return defer(() => {
      const tab = this.newTab();
      return message.pipe(
        tap((text) => this.show(tab, text)),
        catchError((error: unknown) => {
          tab?.close();
          return throwError(() => error);
        }),
      );
    });
  }

  /**
   * Sends a document and then opens its message. Once the document is sent, a message that could not be
   * fetched is no failure of the sending: it is said, and the document offers its own button for it.
   */
  deliver<T>(send: Observable<T>, message: (sent: T) => Observable<WhatsAppMessageDto>): Observable<T> {
    return defer(() => {
      const tab = this.newTab();
      return send.pipe(
        catchError((error: unknown) => {
          tab?.close();
          return throwError(() => error);
        }),
        switchMap((sent) =>
          concat(
            message(sent).pipe(
              tap((text) => this.show(tab, text)),
              catchError(() => {
                tab?.close();
                this.notifier.error(this.i18n.t().whatsApp.notOpened);
                return EMPTY;
              }),
              ignoreElements(),
            ),
            of(sent),
          ),
        ),
      );
    });
  }

  private newTab(): Window | null {
    const tab = window.open('', '_blank');
    if (tab) {
      tab.opener = null;
      tab.document.title = 'WhatsApp';
      tab.document.body.textContent = this.i18n.t().whatsApp.opening;
    }
    return tab;
  }

  private show(tab: Window | null, message: WhatsAppMessageDto): void {
    if (tab) {
      tab.location.href = whatsAppLink(message);
    } else {
      this.notifier.error(this.i18n.t().whatsApp.notOpened);
    }
  }
}

/** Without a number that is certain, WhatsApp asks which contact to send the message to. */
export function whatsAppLink({ phone, text }: WhatsAppMessageDto): string {
  return `https://wa.me/${whatsAppNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`;
}
