import { HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Observable, catchError, concat, defer, forkJoin, ignoreElements, map, of, switchMap, tap, throwError } from 'rxjs';

import { WhatsAppMessageDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { whatsAppNumber } from './contact-actions';
import { DocumentDownload, fileNameFromContentDisposition } from './document-download';
import { Notifier } from './notifier';

/** What goes to the customer: the message, and the document it is about. */
export interface WhatsAppParcel {
  readonly message: Observable<WhatsAppMessageDto>;
  /** Null for an invoice that was issued before its PDF was kept. */
  readonly document: Observable<HttpResponse<Blob>> | null;
  /** Used when the server names no file. */
  readonly fileName: string;
}

/** A parcel that is ready to be shared, waiting for the user's press. */
export interface ReadyParcel {
  readonly message: WhatsAppMessageDto;
  readonly file: File | null;
}

/**
 * Hands a finished message and its PDF to WhatsApp, where the user presses "send" themselves (D163, D164).
 *
 * A link to a chat can carry text only, never a file. So there are two ways:
 *
 * - **On a phone** the system's own share menu hands over the PDF. It opens only on a fresh press, so what
 *   was fetched waits in {@link ready} for the dialog that asks for it.
 * - **On a computer** the chat opens with the text and the PDF is saved beside it, to be dragged in. The
 *   window is opened at once and filled later: a browser opens one only while it handles a click.
 */
@Injectable({ providedIn: 'root' })
export class WhatsApp {
  private readonly api = inject(RenoTrackApi);
  private readonly download = inject(DocumentDownload);
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);

  readonly ready = signal<ReadyParcel | null>(null);

  quote(id: number, number: string): WhatsAppParcel {
    return {
      message: this.api.angebotWhatsAppMessage(id),
      document: this.api.angebotDocument(id),
      fileName: `Angebot-${number}.pdf`,
    };
  }

  invoice(id: number, number: string, hasDocument = true): WhatsAppParcel {
    return {
      message: this.api.invoiceWhatsAppMessage(id),
      document: hasDocument ? this.api.invoiceDocument(id) : null,
      fileName: `Rechnung-${number}.pdf`,
    };
  }

  /** Opens the message of a document that the customer already has a link for. */
  open(parcel: WhatsAppParcel): Observable<unknown> {
    return defer(() => {
      const tab = this.newTab();
      return this.handOver(tab, parcel).pipe(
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
  deliver<T>(send: Observable<T>, parcel: (sent: T) => WhatsAppParcel): Observable<T> {
    return defer(() => {
      const tab = this.newTab();
      return send.pipe(
        catchError((error: unknown) => {
          tab?.close();
          return throwError(() => error);
        }),
        switchMap((sent) =>
          concat(
            this.handOver(tab, parcel(sent)).pipe(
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

  private handOver(tab: Window | null, { message, document, fileName }: WhatsAppParcel): Observable<unknown> {
    // A PDF that cannot be fetched never holds the message back.
    const fetched: Observable<HttpResponse<Blob> | null> = document ?? of(null);
    const file: Observable<File | null> = fetched.pipe(
      map((response) =>
        response?.body
          ? new File(
              [response.body],
              fileNameFromContentDisposition(response.headers.get('Content-Disposition'), fileName),
              { type: 'application/pdf' },
            )
          : null,
      ),
      catchError(() => of(null)),
      tap((loaded) => {
        if (document && !loaded) {
          this.notifier.error(this.i18n.t().whatsApp.pdfFailed);
        }
      }),
    );

    if (sharesFiles()) {
      return forkJoin({ message, file }).pipe(tap((parcel) => this.ready.set(parcel)));
    }
    return message.pipe(
      tap((text) => this.show(tab, text)),
      switchMap(() => file),
      tap((loaded) => {
        if (loaded) {
          this.download.save(loaded, loaded.name);
          this.notifier.success(this.i18n.t().whatsApp.pdfSaved);
        }
      }),
    );
  }

  private newTab(): Window | null {
    if (sharesFiles()) {
      return null;
    }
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

/** Only a phone or a tablet: a computer's share menu knows no WhatsApp chat. */
function sharesFiles(): boolean {
  const sample = new File([''], 'a.pdf', { type: 'application/pdf' });
  return window.matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [sample] });
}

/** Without a number that is certain, WhatsApp asks which contact to send the message to. */
export function whatsAppLink({ phone, text }: WhatsAppMessageDto): string {
  return `https://wa.me/${whatsAppNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`;
}
