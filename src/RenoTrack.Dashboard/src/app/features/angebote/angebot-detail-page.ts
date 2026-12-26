import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { AngebotDetailDto, AngebotReviewCommentDto, InspectionDetailDto, VAT_PERCENT, VatRateDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { PhotoGallery } from '../../shared/photos/photo-gallery';
import { inspectionPhotos } from '../../shared/photos/photo-source';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { Icon } from '../../shared/ui/icons';
import { Notifier } from '../../shared/ui/notifier';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { MailStatus } from '../notifications/mail-status';
import { NotebookDialog } from '../notizen/notebook-dialog';
import { StatusChip } from '../../shared/ui/status-chip';
import { AngebotActions, LeadContact } from './angebot-actions';
import { AngebotCapabilities, capabilitiesFor } from './angebot-capabilities';
import { AngebotPositions } from './angebot-positions';
import { QuoteBuilder } from './quote-builder';

/**
 * The Angebot document — Wireframes **D1** (builder) and **D3** (review), as one screen.
 *
 * ## Why one screen and not two
 *
 * D3 describes itself as "the same read view as D1, but read-only for Admin". Building two
 * components would mean maintaining two renderings of the same commercial document and hoping they
 * agree about what a subtotal is. The document is one thing; **what you may do to it** differs, and
 * that difference is `angebot-capabilities.ts` — one place, unit-tested, derived from
 * `PermissionMatrix.md` and `StateMachine.md` rather than scattered through a template.
 *
 * ## Totals are read, never computed here
 *
 * `NetTotal`/`GrossTotal` are stored fields the aggregate recalculates on every mutation, and the
 * VAT breakdown is computed server-side from the live item collection (CLAUDE.md §2). Summing rows
 * in the browser would produce a second answer to a question that has an authoritative one — and
 * BR-11's rounding is the Domain's, not JavaScript's. So every mutation **re-reads the document**,
 * which is also what Sequence Diagram §4 prescribes ("recalculated on every change").
 *
 * ## Its parts
 *
 * `quote-builder` writes the sections and lines while that is allowed, `angebot-positions` shows them
 * afterwards, `angebot-actions` moves the quote through its workflow, and this page reads the document
 * and shows what surrounds them. They share one `ActionRunner`, so only one action runs at a time.
 *
 * ## Two editors, one document (D115)
 *
 * An Admin may now edit an Inspector's draft, so two people can have this screen open on the same
 * quote. Every versioned write sends the `version` of the document as this screen last read it; if
 * someone else changed it since, the server answers 409 and nothing is saved. Any 409 here — a stale
 * version, a quote that is no longer editable, or a lost race — gets one message and a re-read, so
 * the user is always looking at the current document before they try again.
 */
@Component({
  selector: 'app-angebot-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    DatePipe,
    NgTemplateOutlet,
    RouterLink,
    AngebotActions,
    AngebotPositions,
    MailStatus,
    Dialog,
    ErrorState,
    Icon,
    PhotoGallery,
    QuoteBuilder,
    Skeleton,
    StatusChip,
    NotebookDialog,
  ],
  providers: [ActionRunner],
  templateUrl: './angebot-detail-page.html',
  styleUrl: './angebot-detail-page.scss',
})
export class AngebotDetailPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);
  private readonly route = inject(ActivatedRoute);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly id = Number(this.route.snapshot.paramMap.get('id'));

  protected readonly detail = signal<AngebotDetailDto | null>(null);
  protected readonly notebookOpen = signal(false);
  /** What was seen on site. An addition here: without it the quote is priced all the same. */
  protected readonly visit = signal<InspectionDetailDto | null>(null);
  protected readonly photosOpen = signal(false);
  protected readonly photos = computed(() => {
    const visit = this.visit();
    return visit?.photoCount ? inspectionPhotos(this.api, visit.id) : null;
  });
  protected readonly comments = signal<readonly AngebotReviewCommentDto[]>([]);
  protected readonly leadName = signal<string | null>(null);

  /**
   * Which contact details the Lead has, for a clear refusal before "Senden" (needs the email) and
   * "In Projekt umwandeln" (needs both). Unknown (null) leaves the decision to the server.
   */
  protected readonly leadContact = signal<LeadContact | null>(null);

  /**
   * The quote's progress through its workflow, for the side panel: five steps, each done, current
   * or still to come. `ChangesRequested` is back at the draft; a decided quote has every step done,
   * the decision itself being told by the status chip (accepted or rejected).
   */
  protected readonly steps = computed(() => {
    const labels = this.t().angebotDetail.steps;
    const status = this.detail()?.status;
    const current =
      status === 'InReview'
        ? 1
        : status === 'ApprovedInternally'
          ? 2
          : status === 'Sent'
            ? 3
            : status === 'CustomerApproved' || status === 'CustomerRejected' || status === 'Superseded'
              ? 5
              : 0;

    return (['draft', 'review', 'approved', 'sent', 'decision'] as const).map((id, index) => ({
      id,
      label: labels[id],
      state: index < current ? 'done' : index === current ? 'current' : 'todo',
    }));
  });

  /**
   * The quote's author, for the Admin's confirmations (D115): submitting or taking back someone
   * else's quote names whose quote it is. Read from the staff list only an Admin may request; an
   * author not found there (e.g. a deactivated account) falls back to a generic phrase rather than
   * an internal id.
   */
  protected readonly authorName = signal<string | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');

  protected readonly capabilities = computed<AngebotCapabilities>(() => {
    const angebot = this.detail();
    return angebot
      ? capabilitiesFor(this.auth.role(), angebot.status)
      : capabilitiesFor(null, 'Draft');
  });

  /**
   * The most recent review comment, for the changes-requested banner.
   *
   * Newest last in the history (oldest-first, per the endpoint), so the last entry is the one the
   * Inspector is being asked to act on.
   */
  protected readonly latestComment = computed(() => this.comments().at(-1) ?? null);

  constructor() {
    this.load();
  }

  // ---- Reading -----------------------------------------------------------------------------------

  protected load(): void {
    this.loadState.set('loading');

    forkJoin({
      angebot: this.api.angebot(this.id),
      comments: this.api.angebotReviewComments(this.id).pipe(catchError(() => of([]))),
    }).subscribe({
      next: ({ angebot, comments }) => {
        this.detail.set(angebot);
        this.comments.set(comments);
        this.loadState.set('ready');
        this.loadLeadName(angebot.leadId);
        this.loadAuthorName(angebot.createdByInspectorId);
        this.loadVisit(angebot.inspectionId);
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.loadState.set('error');
      },
    });
  }

  /**
   * The customer's name, from the Lead.
   *
   * A separate request because `AngebotDetailDto` carries `leadId` and no name — and the fix for
   * that belongs in the backend DTO if it is ever wanted, not in a client that invents a field.
   * Failure is silent: a missing name degrades the heading, it does not break the document.
   */
  private loadLeadName(leadId: number): void {
    this.api
      .lead(leadId)
      .pipe(catchError(() => of(null)))
      .subscribe((lead) => {
        this.leadName.set(lead?.name ?? null);
        // Only an explicit null is a missing value; a field the response left out is unknown.
        this.leadContact.set(lead ? { hasEmail: lead.email !== null, hasPhone: lead.phone !== null } : null);
      });
  }

  /** Admin only — an Inspector neither needs the staff list nor may request it. */
  private loadAuthorName(inspectorId: number): void {
    if (this.auth.role() !== 'admin') {
      return;
    }

    this.api
      .staff('Inspector')
      .pipe(
        map((staff) => staff.find((member) => member.id === inspectorId)?.name ?? null),
        catchError(() => of(null)),
      )
      .subscribe((name) => this.authorName.set(name));
  }

  private loadVisit(inspectionId: number | null): void {
    if (inspectionId !== null) {
      this.api
        .inspection(inspectionId)
        .pipe(catchError(() => of(null)))
        .subscribe((visit) => this.visit.set(visit));
    }
  }

  protected reload(): void {
    forkJoin({
      angebot: this.api.angebot(this.id),
      comments: this.api.angebotReviewComments(this.id).pipe(catchError(() => of([]))),
    }).subscribe({
      next: ({ angebot, comments }) => {
        this.detail.set(angebot);
        this.comments.set(comments);
      },
      error: (error: unknown) => this.notifier.error(this.errors.for(error)),
    });
  }

  protected vatLabel(rate: VatRateDto): string {
    return this.i18n.format(this.t().angebotDetail.vatLine, VAT_PERCENT[rate]);
  }
}
