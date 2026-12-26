import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subject, catchError, exhaustMap, filter, forkJoin, fromEvent, interval, map, merge, of, tap } from 'rxjs';

import {
  BOARD_TURNS,
  BoardDto,
  BoardItemDto,
  BoardStationName,
  InspectionDetailDto,
  LeadDto,
  ReceivablesSummaryDto,
} from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { UnsavedChanges } from '../../core/forms/unsaved-changes';
import { addDays } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { AppMenu } from '../../layout/app-menu';
import { GlobalSearch } from '../../layout/global-search';
import { Icon } from '../../shared/ui/icons';
import { ErrorState } from '../../shared/ui/state-panels';
import { NewLeadDialog } from '../workspaces/new-lead-dialog';
import { BoardStation } from './board-station';
import { BoardText, STATION_ICONS, sheetKey } from './board-text';
import { MoneyBar } from './money-bar';
import { NextCard, NextEntry } from './next-card';
import { CustomerSheet } from './sheet/customer-sheet';
import { StationDialog } from './station-dialog';
import { WeekStrip } from './week-strip';

/** How old the board may get while the page is in view. */
export const BOARD_REFRESH_MS = 5 * 60_000;

/** The week strip shows at most five working days, which are never further away than this. */
const WEEK_DAYS = 8;

/**
 * The board: the first page after signing in, and for most days the only one (D162).
 *
 * Every open customer stands at one stop of the road from enquiry to payment. Colour says whose turn it
 * is, and "Als Nächstes" says where to begin. Station, turn, order and every figure are the server's
 * (D78); this page draws them.
 *
 * ## The parts load on their own
 *
 * A failing week or money bar costs that part and not the road. What a role may not see is not asked for:
 * the Bauleitung's board makes no request about money (PermissionMatrix.md §5).
 *
 * ## Kept current
 *
 * The page is left open all day, so it reloads quietly every few minutes while somebody can see it, and
 * when they come back to it. Never while a sheet is open: nothing may move under somebody's hands.
 *
 * ## A sheet has an address
 *
 * `?kunde=lead-12` opens it, so the browser's back button closes it and a link can be sent to a colleague.
 */
@Component({
  selector: 'app-board-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AppMenu,
    BoardStation,
    CustomerSheet,
    ErrorState,
    GlobalSearch,
    Icon,
    MoneyBar,
    NewLeadDialog,
    NextCard,
    StationDialog,
    WeekStrip,
  ],
  templateUrl: './board-page.html',
  styleUrl: './board-page.scss',
})
export class BoardPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly document = inject(DOCUMENT);
  private readonly errors = inject(ErrorMessages);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly unsaved = inject(UnsavedChanges);
  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;

  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');
  protected readonly turns = BOARD_TURNS;

  protected readonly board = signal<BoardDto | null>(null);
  protected readonly boardError = signal<string | null>(null);
  protected readonly visits = signal<readonly InspectionDetailDto[] | null>(null);
  protected readonly visitsFailed = signal(false);
  protected readonly receivables = signal<ReceivablesSummaryDto | null>(null);
  private readonly failedMails = signal(0);
  private readonly backupOverdue = signal(false);

  /** The road is there before the customers are, so that nothing jumps when they arrive. */
  protected readonly placeholders = computed<readonly BoardStationName[]>(() =>
    this.isAdmin()
      ? (Object.keys(STATION_ICONS) as BoardStationName[])
      : ['Visit', 'Quote', 'Deciding', 'Site'],
  );
  protected readonly stationIcons = STATION_ICONS;

  protected readonly newLead = viewChild(NewLeadDialog);
  protected readonly sheet = signal<string | null>(null);
  protected readonly pressed = signal<BoardItemDto | null>(null);
  protected readonly listed = signal<BoardStationName | null>(null);

  /** What the board says about the open sheet, also when it was opened by a link. */
  protected readonly item = computed(() => {
    const pressed = this.pressed();
    const key = this.sheet();
    const known = [...(this.board()?.queue ?? []), ...(this.board()?.stations.flatMap(({ items }) => items) ?? [])];
    return pressed ?? known.find((item) => sheetKey(item) === key) ?? null;
  });

  private readonly requests = new Subject<void>();
  private loadedAt = 0;

  private readonly noCustomers = computed(() => this.board()?.stations.every(({ total }) => total === 0) ?? false);

  /**
   * The server's queue, and between it the two things only the office can notice: a mail that never left,
   * which may be what a customer waits for, and a backup that is missing (D136, D161).
   */
  protected readonly entries = computed<readonly NextEntry[] | null>(() => {
    const board = this.board();
    if (!board) {
      return null;
    }
    const t = this.t().board;
    const entries: NextEntry[] = board.queue.map((item) => ({
      key: sheetKey(item),
      icon: this.text.icon(item),
      title: item.customerName,
      hint: this.text.reason(item),
      overdue: item.turn === 'Overdue',
      item,
    }));

    if (this.backupOverdue()) {
      const later = entries.findIndex(({ item }) => item && ['FollowUp', 'ScheduleVisit', 'CompleteProject'].includes(item.step ?? ''));
      entries.splice(later < 0 ? entries.length : later, 0, {
        key: 'backup',
        icon: 'backup',
        title: t.backupOverdue,
        hint: t.backupOverdueHint,
        overdue: false,
        link: { route: '/sicherung' },
      });
    }
    const mails = this.failedMails();
    if (mails) {
      entries.unshift({
        key: 'mails',
        icon: 'mail',
        title: mails === 1 ? t.mailsFailed : this.i18n.format(t.mailsFailedMany, mails),
        hint: t.mailsFailedHint,
        overdue: false,
        link: { route: '/benachrichtigungen', query: { status: 'Failed' } },
      });
    }
    if (!entries.length && this.isAdmin() && this.noCustomers()) {
      entries.push({ key: 'first', icon: 'plus', title: t.noCustomers, hint: t.noCustomersHint, overdue: false });
    }
    return entries;
  });

  constructor() {
    this.requests.pipe(exhaustMap(() => this.fetch()), takeUntilDestroyed()).subscribe();

    merge(interval(BOARD_REFRESH_MS), fromEvent(this.document, 'visibilitychange'))
      .pipe(
        filter(() => this.document.visibilityState === 'visible' && !this.occupied() && this.isStale()),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.load());

    this.route.queryParamMap
      .pipe(
        map((query) => query.get('kunde')),
        takeUntilDestroyed(),
      )
      .subscribe((key) => void this.follow(key));

    this.load();
  }

  protected load(): void {
    this.requests.next();
  }

  protected count(turn: (typeof BOARD_TURNS)[number]): number {
    return this.board()?.counts[turn] ?? 0;
  }

  protected open(item: BoardItemDto): void {
    this.listed.set(null);
    this.pressed.set(item);
    this.openKey(sheetKey(item));
  }

  protected openVisit({ leadId }: InspectionDetailDto): void {
    this.openKey(`lead-${leadId}`);
  }

  protected openNew({ id }: LeadDto): void {
    this.load();
    this.openKey(`lead-${id}`);
  }

  protected openKey(key: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { kunde: key } });
  }

  /** The sheet asked before closing where something typed would be lost, so nothing is asked again. */
  protected close(): void {
    if (this.sheet() !== null) {
      this.sheet.set(null);
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  protected finish(): void {
    this.close();
    this.load();
  }

  /** The sheet follows the address. Going back over typed text asks first, like every other way out. */
  private async follow(key: string | null): Promise<void> {
    const shown = this.sheet();
    if (key === shown) {
      return;
    }
    if (shown !== null && !(await this.unsaved.confirmLeave())) {
      this.openKey(shown);
      return;
    }
    if (this.pressed() && key !== sheetKey(this.pressed()!)) {
      this.pressed.set(null);
    }
    this.sheet.set(this.route.snapshot.queryParamMap.get('kunde'));
  }

  private occupied(): boolean {
    return this.sheet() !== null || this.listed() !== null;
  }

  private isStale(): boolean {
    // A second of tolerance: the timer and the loads it starts drift against each other.
    return Date.now() - this.loadedAt >= BOARD_REFRESH_MS - 1_000;
  }

  private fetch(): Observable<unknown> {
    const today = addDays(new Date(), 0);

    const board = this.api.board().pipe(
      tap((data) => {
        this.board.set(data);
        this.boardError.set(null);
        this.loadedAt = Date.now();
      }),
      catchError((error: unknown) => {
        // What is on screen stays: a road of five minutes ago is better than none.
        this.boardError.set(this.errors.for(error));
        return of(null);
      }),
    );
    const visits = this.api.inspections(today, addDays(today, WEEK_DAYS)).pipe(
      tap((data) => {
        this.visits.set(data);
        this.visitsFailed.set(false);
      }),
      catchError(() => {
        this.visitsFailed.set(this.visits() === null);
        return of(null);
      }),
    );

    return forkJoin([board, visits, ...(this.isAdmin() ? this.office() : [])]);
  }

  /** What only the Verwaltung is told. A check that failed keeps what was known before. */
  private office(): readonly Observable<unknown>[] {
    const quietly = <T>(request: Observable<T>, use: (value: T) => void) =>
      request.pipe(tap(use), catchError(() => of(null)));

    return [
      quietly(this.api.receivables(), (sums) => this.receivables.set(sums)),
      quietly(this.api.notificationDeliveries({ status: 'Failed', page: 1, pageSize: 1 }), ({ totalCount }) =>
        this.failedMails.set(totalCount),
      ),
      quietly(this.api.backupStatus(), ({ isOverdue }) => this.backupOverdue.set(isOverdue)),
    ];
  }
}
