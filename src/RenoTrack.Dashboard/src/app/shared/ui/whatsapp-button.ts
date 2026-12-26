import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Observable } from 'rxjs';

import { WhatsAppMessageDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from './action-runner';
import { Icon } from './icons';
import { WhatsApp } from './whatsapp';

/** Opens WhatsApp with the message for a document that has been sent. Changes nothing (D163). */
@Component({
  selector: 'app-whatsapp-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  providers: [ActionRunner],
  template: `
    <button type="button" class="rt-button" [class.rt-button--small]="small()" [disabled]="busy()" (click)="open()">
      <app-icon name="chat" /> {{ t().whatsApp.open }}
    </button>
  `,
  styles: `
    :host {
      display: inline-block;
    }
    .rt-button {
      --icon-size: 20px;
    }
  `,
})
export class WhatsAppButton {
  readonly message = input.required<Observable<WhatsAppMessageDto>>();
  readonly small = input(false);

  private readonly actions = inject(ActionRunner);
  private readonly whatsApp = inject(WhatsApp);
  protected readonly t = inject(I18n).t;
  protected readonly busy = this.actions.busy;

  protected open(): void {
    this.actions.run(this.whatsApp.open(this.message()));
  }
}
