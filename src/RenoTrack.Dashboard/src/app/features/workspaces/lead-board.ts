import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import {
  InspectionDetailDto,
  LEAD_STATUSES,
  LeadDto,
  LeadStatusDto,
  TERMINAL_LEAD_STATUSES,
} from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { daysSince } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { initials } from '../../shared/ui/initials';

/** Cards loaded per column at a time. */
export const BOARD_COLUMN_SIZE = 20;

interface Column {
  readonly status: LeadStatusDto;
  readonly leads: readonly LeadDto[];
  /** Every enquiry in this status, or null until the server has said how many there are. */
  readonly total: number | null;
  /** Pages loaded so far. Counted, because duplicates are dropped and the cards say too little. */
  readonly pages: number;
  readonly loading: boolean;
  readonly failed: boolean;
}

/** The pipeline, plus what was won. Lost and disqualified enquiries are reached through the filter. */
const BOARD_STATUSES = LEAD_STATUSES.filter(
  (status) => !TERMINAL_LEAD_STATUSES.includes(status) || status === 'Won',
);

/**
 * The Leads as a board: one column per status, one card per enquiry. Read-only, because a status moves
 * only through the action that causes it (BR-7).
 *
 * **Each column loads on its own.** Sorting one page of the list into columns showed the newest 25
 * enquiries and called that the pipeline: older ones were missing and every count was wrong. Now a
 * column's number is the server's, and a column with more cards than are loaded says so.
 */
@Component({
  selector: 'app-lead-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  template: `
    <!--
      The board: one column per status, one card per enquiry. Read-only like the list — a
      status moves only through the action that causes it (BR-7), so cards cannot be dragged.
    -->
    <div class="board" [style.--columns]="columns().length">
      @for (column of columns(); track column.status) {
        <section class="board__column" [attr.aria-label]="column.label">
          <header class="board__head">
            <span>{{ column.label }}</span>
            <span class="board__count">{{ column.total ?? '–' }}</span>
          </header>

          @for (lead of column.leads; track lead.id) {
            <a class="card" [class.card--hot]="waitingDays(lead) !== null" [routerLink]="['/leads', lead.id]">
              <span class="card__top">
                <span class="card__avatar" aria-hidden="true">{{ initials(lead.name) }}</span>
                <span class="card__source">{{ t().leadSource[lead.source] }}</span>
              </span>
              <span class="card__name">{{ lead.name }}</span>
              @if (lead.address) {
                <span class="card__meta">{{ lead.address }}</span>
              }
              @if (lead.phone) {
                <span class="card__meta">{{ lead.phone }}</span>
              }
              @if (!lead.phone || !lead.email) {
                <span class="card__missing">{{ t().leads.contactMissing }}</span>
              }

              @if (visitFor(lead.id); as visit) {
                <span class="card__visit" [class.card__visit--done]="visit.completedAt">
                  {{ visit.scheduledAt | date: t().formats.date : undefined : locale() }}
                  · {{ visit.scheduledAt | date: t().formats.time : undefined : locale() }}
                  @if (visit.completedAt) {
                    · {{ t().leads.visitDone }}
                  }
                </span>
              }

              @if (waitingDays(lead); as days) {
                <span class="card__warn">
                  {{ t().leads.waitingPrefix }} {{ days }} {{ t().leads.waitingSuffix }}
                </span>
              }
            </a>
          }

          @if (column.failed) {
            <p class="board__empty" role="alert">
              {{ t().leads.boardColumnFailed }}
              <button type="button" class="board__more" (click)="loadMore(column.status)">
                {{ t().actions.retry }}
              </button>
            </p>
          } @else if (column.total === 0) {
            <p class="board__empty">{{ t().leads.boardColumnEmpty }}</p>
          } @else if (column.leads.length < (column.total ?? 0)) {
            <button type="button" class="board__more" [disabled]="column.loading" (click)="loadMore(column.status)">
              {{ i18n.format(t().leads.boardMore, column.leads.length, column.total ?? 0) }}
            </button>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .board {
      display: grid;
      grid-template-columns: repeat(var(--columns), minmax(190px, 1fr));
      gap: var(--rt-space-3);
      overflow-x: auto;
      padding-bottom: var(--rt-space-2);
    }
    .board__column {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      min-width: 0;
      padding: var(--rt-space-3);
      background: var(--rt-surface-sunken);
      border-radius: var(--rt-radius-lg);
    }
    .board__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 4px 6px;
      font-size: 13px;
      font-weight: 700;
    }
    /* With room for it, each column scrolls by itself, so the page stays one screen and the heads stay
       in view. On a phone one page scrolls, because a box that scrolls inside a page is a trap there. */
    @media (min-width: 900px) {
      .board__column {
        max-height: max(420px, calc(100vh - 160px));
        overflow-y: auto;
        padding-top: 0;
      }
      .board__head {
        position: sticky;
        top: 0;
        z-index: 1;
        padding-top: var(--rt-space-3);
        background: var(--rt-surface-sunken);
      }
    }
    .board__count {
      padding: 1px 9px;
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-pill);
      color: var(--rt-text-muted);
      font-size: 12px;
    }
    .board__empty {
      margin: 0;
      padding: var(--rt-space-4) var(--rt-space-2);
      border: 1.5px dashed var(--rt-border-strong);
      border-radius: var(--rt-radius-md);
      color: var(--rt-text-muted);
      font-size: 12px;
      text-align: center;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 13px;
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-md);
      box-shadow: 0 1px 2px rgb(20 24 33 / 6%);
      color: inherit;
      text-decoration: none;
      transition:
        box-shadow var(--rt-motion-fast) var(--rt-ease),
        transform var(--rt-motion-fast) var(--rt-ease);
    }
    .card:hover {
      box-shadow: var(--rt-shadow-2);
      transform: translateY(-1px);
    }
    /* A new enquiry left waiting: outlined in red so it is found before anything else. */
    .card--hot {
      box-shadow: inset 0 0 0 2px #ff8a7a;
    }
    .card__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .card__avatar {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #dfe5f0;
      color: var(--rt-brand);
      font-size: 11px;
      font-weight: 700;
    }
    .card__missing {
      align-self: flex-start;
      padding: 2px 8px;
      border-radius: 999px;
      background: #fff4e5;
      color: var(--rt-accent-text);
      font-size: 12px;
      font-weight: 600;
    }

    .card__source {
      padding: 2px 8px;
      background: var(--rt-surface-sunken);
      border-radius: var(--rt-radius-sm);
      color: var(--rt-text-muted);
      font-size: 11px;
      font-weight: 700;
    }
    .card__name {
      min-width: 0;
      overflow-wrap: anywhere;
      font-size: 14px;
      font-weight: 700;
    }
    .card__meta {
      overflow: hidden;
      color: var(--rt-text-muted);
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .card__visit {
      align-self: flex-start;
      margin-top: 8px;
      padding: 3px 8px;
      background: var(--rt-accent-soft);
      border-radius: var(--rt-radius-sm);
      color: var(--rt-accent-text);
      font-size: 11.5px;
      font-weight: 700;
    }
    .card__visit--done {
      background: var(--rt-status-won-bg);
      color: var(--rt-status-won-fg);
    }
    .card__warn {
      margin-top: 8px;
      color: var(--rt-danger);
      font-size: 11.5px;
      font-weight: 700;
    }
    .board__more {
      min-height: 36px;
      background: none;
      border: 0;
      color: var(--rt-brand);
      font: inherit;
      font-size: 12.5px;
      font-weight: 650;
      cursor: pointer;
    }
    .board__more:hover {
      text-decoration: underline;
    }
  `,
})
export class LeadBoard {
  readonly status = input<LeadStatusDto | null>(null);
  readonly searchTerm = input<string>();
  readonly visits = input<ReadonlyMap<number, InspectionDetailDto> | null>(null);

  /** The number of enquiries on the whole board, once every column knows its own. */
  readonly counted = output<number>();

  private readonly api = inject(RenoTrackApi);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly initials = initials;

  private readonly data = signal<readonly Column[]>([]);
  private requests = new Subscription();

  protected readonly columns = computed(() =>
    this.data().map((column) => ({ ...column, label: this.t().leadStatus[column.status] })),
  );

  constructor() {
    effect(() => {
      const status = this.status();
      this.searchTerm();
      untracked(() => this.start(status ? [status] : BOARD_STATUSES));
    });
    inject(DestroyRef).onDestroy(() => this.requests.unsubscribe());
  }

  protected loadMore(status: LeadStatusDto): void {
    const column = this.data().find((entry) => entry.status === status)!;
    this.change(status, { loading: true, failed: false });

    this.requests.add(
      this.api
        .leads({
          status,
          searchTerm: this.searchTerm(),
          page: column.pages + 1,
          pageSize: BOARD_COLUMN_SIZE,
        })
        .subscribe({
          next: (page) => {
            // An enquiry that arrived in between pushes one from the last page onto this one.
            const known = new Set(column.leads.map((lead) => lead.id));
            this.change(status, {
              leads: [...column.leads, ...page.items.filter((lead) => !known.has(lead.id))],
              total: page.totalCount,
              pages: column.pages + 1,
              loading: false,
            });
          },
          error: () => this.change(status, { loading: false, failed: true }),
        }),
    );
  }

  protected visitFor(leadId: number): InspectionDetailDto | undefined {
    return this.visits()?.get(leadId);
  }

  /**
   * Days a new enquiry has waited without a visit being planned, from the second day on, when the
   * customer is likely to start calling someone else. Null when there is nothing to flag.
   */
  protected waitingDays(lead: LeadDto): number | null {
    if (lead.status !== 'New') {
      return null;
    }
    const days = daysSince(lead.createdAt);
    return days >= 2 ? days : null;
  }

  private start(statuses: readonly LeadStatusDto[]): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.data.set(statuses.map((status) => ({ status, leads: [], total: null, pages: 0, loading: true, failed: false })));
    statuses.forEach((status) => this.loadMore(status));
  }

  private change(status: LeadStatusDto, change: Partial<Column>): void {
    this.data.update((columns) =>
      columns.map((column) => (column.status === status ? { ...column, ...change } : column)),
    );

    const totals = this.data().map((column) => column.total);
    if (totals.every((total) => total !== null)) {
      this.counted.emit(totals.reduce<number>((sum, total) => sum + (total ?? 0), 0));
    }
  }
}
