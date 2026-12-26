import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n';
import { Dialog } from './dialog';
import { Icon } from './icons';
import { Notifier } from './notifier';
import { WhatsApp, whatsAppLink } from './whatsapp';

/**
 * The last press on a phone: the PDF goes to WhatsApp through the system's share menu (D164).
 *
 * It stays open afterwards. Whether the text arrives together with the file is up to WhatsApp, so the
 * message keeps a button of its own.
 */
@Component({
  selector: 'app-whatsapp-share',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dialog, Icon],
  template: `
    <app-dialog
      [open]="parcel() !== null"
      [heading]="t().whatsApp.shareTitle"
      [description]="parcel()?.file ? t().whatsApp.shareHint : ''"
      (closed)="close()"
    >
      @if (parcel(); as parcel) {
        <p class="to">
          <span>{{ parcel.message.phone }}</span>
          @if (parcel.file; as file) {
            <span class="file"><app-icon name="document" /> {{ file.name }}</span>
          }
        </p>
        @if (parcel.file) {
          <button type="button" class="rt-button rt-button--primary" (click)="share()">{{ t().whatsApp.sharePdf }}</button>
        }
        <a class="rt-button" [class.rt-button--primary]="!parcel.file" [href]="link()" target="_blank" rel="noopener">
          <app-icon name="chat" /> {{ t().whatsApp.openMessage }}
        </a>
      }
      <button dialogActions type="button" class="rt-button" (click)="close()">{{ t().actions.close }}</button>
    </app-dialog>
  `,
  styles: `
    .to {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      margin: 0;
      font-size: 18px;
      font-weight: 600;
    }
    .file {
      display: flex;
      align-items: center;
      gap: var(--rt-space-2);
      font-size: 16px;
      font-weight: 400;
      overflow-wrap: anywhere;
    }
    .rt-button {
      min-height: 56px;
      --icon-size: 20px;
    }
  `,
})
export class WhatsAppShare {
  private readonly whatsApp = inject(WhatsApp);
  private readonly notifier = inject(Notifier);
  protected readonly t = inject(I18n).t;

  protected readonly parcel = this.whatsApp.ready.asReadonly();
  protected readonly link = computed(() => {
    const parcel = this.parcel();
    return parcel ? whatsAppLink(parcel.message) : '';
  });

  protected share(): void {
    const parcel = this.parcel();
    if (!parcel?.file) {
      return;
    }
    // Nothing may be awaited before this line: the share menu opens only while the press is handled.
    navigator.share({ files: [parcel.file], text: parcel.message.text }).catch((error: unknown) => {
      // Closing the share menu again is a decision, not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.notifier.error(this.t().whatsApp.shareFailed);
      }
    });
  }

  protected close(): void {
    this.whatsApp.ready.set(null);
  }
}
