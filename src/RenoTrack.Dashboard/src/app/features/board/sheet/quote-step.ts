import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Observable, switchMap, tap } from 'rxjs';

import { DeliveryChannelDto, REVIEW_COMMENT_MAX, VAT_PERCENT } from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { Auth } from '../../../core/auth/auth';
import { I18n } from '../../../core/i18n/i18n';
import { ActionRunner } from '../../../shared/ui/action-runner';
import { ConfirmButton } from '../../../shared/ui/confirm-button';
import { Notifier } from '../../../shared/ui/notifier';
import { PdfButton } from '../../../shared/ui/pdf-button';
import { SendChoice } from '../../../shared/ui/send-choice';
import { WhatsApp } from '../../../shared/ui/whatsapp';
import { WhatsAppButton } from '../../../shared/ui/whatsapp-button';
import { capabilitiesFor } from '../../angebote/angebot-capabilities';
import { MailStatus } from '../../notifications/mail-status';
import { BoardText } from '../board-text';
import { ContactGap } from './contact-gap';
import { SheetData } from './sheet-data';

/** A quote on its way: written, checked, sent, answered. Which of these is offered depends on its state. */
@Component({
  selector: 'app-quote-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ConfirmButton, ContactGap, MailStatus, PdfButton, SendChoice, WhatsAppButton],
  providers: [ActionRunner],
  templateUrl: './quote-step.html',
  styleUrl: './quote-step.scss',
})
export class QuoteStep {
  readonly data = input.required<SheetData>();
  readonly finished = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly actions = inject(ActionRunner);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly whatsApp = inject(WhatsApp);
  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly commentMax = REVIEW_COMMENT_MAX;
  protected readonly percent = VAT_PERCENT;

  protected readonly gap = viewChild(ContactGap);
  /** What is being typed: why the quote goes back, or why the customer said no. */
  protected readonly writing = signal<'back' | 'no' | null>(null);
  protected readonly comment = signal('');

  protected readonly angebot = computed(() => this.data().angebot!);
  protected readonly can = computed(() => capabilitiesFor(this.auth.role(), this.angebot().status));
  protected readonly author = computed(() => this.data().visit?.inspectorName ?? this.t().roles.inspector);
  protected readonly total = computed(() => this.text.money(this.angebot().grossTotal));
  protected readonly document = computed(() => this.api.angebotDocument(this.angebot().id));

  protected readonly parcel = computed(() => this.whatsApp.quote(this.angebot().id, this.angebot().angebotNumber));

  protected write(kind: 'back' | 'no' | null): void {
    this.comment.set('');
    this.writing.set(kind);
  }

  /**
   * Approves the quote where that is still to be done, and sends it.
   *
   * Two requests behind one button: when only the second one fails, the quote is approved, and that is
   * said. It then stands on the board as "not sent yet", so nothing is approved a second time.
   */
  protected send(channel: DeliveryChannelDto): void {
    const { id, status, version } = this.angebot();
    let approved = false;

    const request = this.gap()!
      .save()
      .pipe(
        switchMap(() =>
          status === 'InReview'
            ? this.api.approveAngebot(id, version).pipe(
                tap(() => (approved = true)),
                switchMap(() => this.api.sendAngebot(id, channel)),
              )
            : this.api.sendAngebot(id, channel),
        ),
      );

    const byWhatsApp = channel === 'WhatsApp';
    const delivery = byWhatsApp ? this.whatsApp.deliver(request, () => this.parcel()) : request;

    this.run(delivery, byWhatsApp ? this.t().whatsApp.quoteReady : this.t().angebotDetail.sent, () => {
      if (approved) {
        this.notifier.error(this.t().sheet.approvedNotSent);
        this.finished.emit();
      }
      return approved;
    });
  }

  protected markSent(): void {
    this.run(this.api.markAngebotSent(this.angebot().id), this.t().angebotDetail.markedSent);
  }

  protected sendBack(): void {
    const { id, version } = this.angebot();
    this.run(this.api.requestAngebotChanges(id, version, this.comment().trim()), this.t().angebotDetail.changesRequested);
  }

  protected correct(): void {
    const { id, version } = this.angebot();
    this.run(
      this.api.returnAngebotForCorrection(id, version).pipe(tap(() => void this.router.navigate(['/angebote', id]))),
      this.t().angebotDetail.returnedForCorrection,
    );
  }

  protected decide(decision: 'Approve' | 'Reject'): void {
    this.run(
      this.api.recordAngebotDecision(this.angebot().id, decision, this.comment().trim() || undefined),
      this.t().angebotDetail.decisionRecorded,
    );
  }

  private run(request: Observable<unknown>, success: string, refused?: () => boolean): void {
    this.actions.run(request, {
      success,
      refused,
      close: () => this.finished.emit(),
      conflict: this.t().angebotDetail.conflictReloaded,
    });
  }
}
