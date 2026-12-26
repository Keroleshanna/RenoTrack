import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { ApiError } from '../../core/api/api-error';
import { AngebotDetailDto, DeliveryChannelDto, REVIEW_COMMENT_MAX } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { ConfirmButton } from '../../shared/ui/confirm-button';
import { Dialog } from '../../shared/ui/dialog';
import { DocumentDownload, fileNameFromContentDisposition } from '../../shared/ui/document-download';
import { MoreMenu } from '../../shared/ui/more-menu';
import { Notifier } from '../../shared/ui/notifier';
import { WhatsApp } from '../../shared/ui/whatsapp';
import { WhatsAppButton } from '../../shared/ui/whatsapp-button';
import { BoardText } from '../board/board-text';
import { capabilitiesFor } from './angebot-capabilities';
import { DuplicateDialog } from './duplicate-dialog';

/** Actions with a consequence outside this screen. Each is confirmed first (D83). */
type Confirmable =
  | 'approve'
  | 'returnForCorrection'
  | 'send'
  | 'resend'
  | 'markSent'
  | 'revise'
  | 'customerApproved'
  | 'convert';

/** Which contact details the enquiry has. Unknown leaves the decision to the server. */
export interface LeadContact {
  readonly hasEmail: boolean;
  readonly hasPhone: boolean;
}

/**
 * What this role may do with this quote now, in the order the workflow runs.
 *
 * Nothing here decides whether an action is allowed: `angebot-capabilities.ts` hides what a role cannot
 * reach, and the server refuses the rest (CLAUDE.md §23).
 */
@Component({
  selector: 'app-angebot-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, ConfirmButton, Dialog, DuplicateDialog, MoreMenu, WhatsAppButton],
  templateUrl: './angebot-actions.html',
  styles: `
    :host {
      display: block;
      --rt-button: var(--rt-ground);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--rt-space-2);
    }
    /* From the least to the most: what changes nothing, then a No, then the step forward. */
    .actions > .rt-button--danger {
      order: 1;
    }
    .actions > .rt-button--primary {
      order: 2;
    }
    /* What handing it over means stands right beside the button that does it. */
    .hint {
      flex: 1 1 260px;
      order: 2;
      margin: 0 var(--rt-space-2);
      color: var(--rt-ink-soft);
      font-size: 14px;
      line-height: 1.35;
      text-align: right;
    }
    .submit {
      flex: 0 1 auto;
      order: 3;
      --confirm-height: 56px;
      --confirm-size: 18px;
    }
    @media (max-width: 799px) {
      .actions > .rt-button {
        flex: 1 1 auto;
      }
      /* The one step forward comes first and takes the whole row. */
      .actions > .rt-button--primary,
      .submit {
        flex: 1 1 100%;
        order: -1;
      }
      .hint {
        flex-basis: 100%;
        margin: var(--rt-space-2) 0 0;
        text-align: left;
      }
    }
  `,
})
export class AngebotActions {
  readonly angebot = input.required<AngebotDetailDto>();
  readonly leadContact = input<LeadContact | null>(null);

  /**
   * Whose quote it is, for the Admin's confirmations (D115). `null` when the author is not in the staff
   * list, e.g. a deactivated account: then a generic phrase is used, never an internal id.
   */
  readonly authorName = input<string | null>(null);

  /** Why the quote cannot be handed over yet, in the button's own words. */
  readonly blocked = input<string | null>(null);

  /** The quote was changed, or an action was refused because it had moved on: read it again. */
  readonly changed = output<void>();

  private readonly actions = inject(ActionRunner);
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly documentDownload = inject(DocumentDownload);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);
  private readonly text = inject(BoardText);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly whatsApp = inject(WhatsApp);

  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly commentMax = REVIEW_COMMENT_MAX;
  protected readonly capabilities = computed(() => capabilitiesFor(this.auth.role(), this.angebot().status));

  protected readonly total = computed(() => this.text.money(this.angebot().grossTotal));

  protected readonly confirming = signal<Confirmable | null>(null);
  /** Sending asks how, instead of only whether (D163). */
  protected readonly choosingChannel = computed(() => this.confirming() === 'send' || this.confirming() === 'resend');
  protected readonly noEmail = computed(() => this.leadContact()?.hasEmail === false);
  protected readonly parcel = computed(() => this.whatsApp.quote(this.angebot().id, this.angebot().angebotNumber));
  protected readonly changesDialogOpen = signal(false);
  protected readonly rejectDialogOpen = signal(false);
  protected readonly duplicateOpen = signal(false);
  protected readonly downloadingPdf = signal(false);

  /** Until the quote is approved internally, its PDF carries the ENTWURF mark. */
  protected readonly pdfIsDraft = computed(() =>
    ['Draft', 'InReview', 'ChangesRequested'].includes(this.angebot().status),
  );

  protected readonly changesForm = new FormGroup({
    comment: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly rejectForm = new FormGroup({
    reason: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(1000)] }),
  });

  // ---- Confirmed actions -------------------------------------------------------------------------

  protected confirm(action: Confirmable): void {
    this.confirming.set(action);
  }

  protected confirmationHeading(): string {
    const action = this.confirming();
    return action ? this.t().angebotDetail.confirm[`${action}Title`] : '';
  }

  protected confirmationBody(): string {
    const action = this.confirming();
    if (!action) {
      return '';
    }

    const t = this.t().angebotDetail;
    const author = this.authorName() ?? t.authorFallback;
    return this.i18n.format(t.confirm[`${action}Body`], author);
  }

  protected runConfirmed(): void {
    const { id, version } = this.angebot();
    const t = this.t().angebotDetail;
    const contact = this.leadContact();

    switch (this.confirming()) {
      case 'approve':
        // The version this Admin looked at: a quote changed in the meantime is refused, not approved
        // unseen (D115).
        return this.write(this.api.approveAngebot(id, version), t.approved);
      case 'returnForCorrection':
        return this.write(this.api.returnAngebotForCorrection(id, version), t.returnedForCorrection);
      case 'markSent':
        return this.write(this.api.markAngebotSent(id), t.markedSent);
      case 'customerApproved':
        return this.write(this.api.recordAngebotDecision(id, 'Approve'), t.decisionRecorded);
      case 'revise':
        return this.open(this.api.reviseAngebot(id), t.revised, '/angebote');
      case 'convert':
        return contact && !contact.hasPhone
          ? this.refuse(t.convertNeedsContact)
          : this.open(this.api.convertAngebotToProject(id), t.converted, '/projekte');
    }
  }

  /** The first send, or a new link in place of the old one. */
  protected sendBy(channel: DeliveryChannelDto): void {
    const { id } = this.angebot();
    const again = this.confirming() === 'resend';
    const request = again ? this.api.resendAngebot(id, channel) : this.api.sendAngebot(id, channel);

    if (channel === 'WhatsApp') {
      this.write(this.whatsApp.deliver(request, () => this.parcel()), this.t().whatsApp.quoteReady);
    } else {
      this.write(request, again ? this.t().angebotDetail.resent : this.t().angebotDetail.sent);
    }
  }

  /** Asked in place by its button, with the consequence written beneath it. */
  protected submit(): void {
    const { id, version } = this.angebot();
    this.write(this.api.submitAngebotForReview(id, version), this.t().angebotDetail.submitted);
  }

  /**
   * An Admin submitting someone else's quote is told whose it is, and that no email goes out: only an
   * Inspector's submission triggers one (SRS FR-9.2).
   */
  protected submitHint(): string {
    const t = this.t().angebotDetail;
    return this.auth.role() === 'admin'
      ? this.i18n.format(t.confirm.submitByAdminBody, this.authorName() ?? t.authorFallback)
      : t.confirm.submitBody;
  }

  // ---- Actions with input ------------------------------------------------------------------------

  protected openRejectDialog(): void {
    this.rejectForm.reset({ reason: '' });
    this.rejectDialogOpen.set(true);
  }

  protected recordRejection(): void {
    if (this.rejectForm.invalid) {
      this.rejectForm.markAllAsTouched();
      return;
    }
    this.write(
      this.api.recordAngebotDecision(this.angebot().id, 'Reject', this.rejectForm.getRawValue().reason.trim()),
      this.t().angebotDetail.decisionRecorded,
    );
  }

  protected openChangesDialog(): void {
    this.changesForm.reset({ comment: '' });
    this.changesDialogOpen.set(true);
  }

  protected requestChanges(): void {
    const comment = this.changesForm.getRawValue().comment.trim();
    if (!comment) {
      this.changesForm.reset({ comment: '' });
      this.changesForm.markAllAsTouched();
      return;
    }
    this.write(
      this.api.requestAngebotChanges(this.angebot().id, this.angebot().version, comment),
      this.t().angebotDetail.changesRequested,
    );
  }

  /** The copy is what the user wants to work on next, so the screen moves to it (FR-4.11). */
  protected duplicate(targetLeadId: number): void {
    this.open(
      this.api.duplicateAngebot(this.angebot().id, targetLeadId),
      this.t().angebotDetail.duplicated,
      '/angebote',
    );
  }

  /** The offer as a PDF, to send from the company's own mailbox. Changes nothing. */
  protected downloadPdf(): void {
    const { id, angebotNumber } = this.angebot();
    const failed = this.t().angebotDetail.downloadPdfFailed;
    this.downloadingPdf.set(true);

    this.api.angebotDocument(id).subscribe({
      next: (response) => {
        this.downloadingPdf.set(false);
        if (!response.body) {
          this.notifier.error(failed);
          return;
        }
        this.documentDownload.save(
          response.body,
          fileNameFromContentDisposition(
            response.headers.get('Content-Disposition'),
            `Angebot-${angebotNumber}.pdf`,
          ),
        );
      },
      error: (error: unknown) => {
        this.downloadingPdf.set(false);
        const kind = error instanceof ApiError ? error.kind : 'server';
        this.notifier.error(kind === 'server' || kind === 'notFound' ? failed : this.errors.for(error));
      },
    });
  }

  // ---- Plumbing ----------------------------------------------------------------------------------

  private write(request: Observable<unknown>, success: string): void {
    this.actions.run(request, {
      success,
      close: () => this.closeDialogs(),
      reload: () => this.changed.emit(),
      conflict: this.t().angebotDetail.conflictReloaded,
    });
  }

  /** For an action whose result is another record: the screen goes there. */
  private open(request: Observable<{ readonly id: number }>, success: string, route: string): void {
    this.actions.run(request, {
      success,
      close: () => this.closeDialogs(),
      done: ({ id }) => void this.router.navigate([route, id]),
      conflict: this.t().angebotDetail.conflictReloaded,
      refused: (error) => {
        // Only a refusal can mean that this quote has moved on; after success the screen is left.
        if (error.kind === 'conflict') {
          this.changed.emit();
        }
        return false;
      },
    });
  }

  private refuse(message: string): void {
    this.closeDialogs();
    this.notifier.error(message);
  }

  private closeDialogs(): void {
    this.confirming.set(null);
    this.changesDialogOpen.set(false);
    this.rejectDialogOpen.set(false);
    this.duplicateOpen.set(false);
  }
}
