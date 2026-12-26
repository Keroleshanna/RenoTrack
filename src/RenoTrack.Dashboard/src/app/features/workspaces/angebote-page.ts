import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { RenoTrackApi } from '../../core/api/renotrack-api';
import {
  ANGEBOT_STATUSES,
  AngebotListItemDto,
  AngebotStatusDto,
  FOLLOW_UP_DAYS,
  PagedResult,
} from '../../core/api/contracts';
import { Auth } from '../../core/auth/auth';
import { daysSince } from '../../core/format/calendar';
import { StatusChip } from '../../shared/ui/status-chip';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';
import { ListQuery, WorkspacePage } from './workspace-page';

/**
 * The Angebote workspace — every quote, its state and its value.
 *
 * **The commercial heart of the product.** `SRS.md` §1.1 says the whole system exists to replace a
 * 3–4 hour manual Word/Excel job, and this is where that work is tracked.
 *
 * Reached from the Cockpit's decision queue with `?status=InReview`, so the count on the tile and
 * the rows here are the same query and cannot disagree.
 *
 * Scoping is server-side: an Admin sees every quote, an Inspector only their own.
 */
@Component({
  selector: 'app-angebote-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DatePipe, RouterLink, StatusChip, WorkspaceChrome],
  template: `
    <app-workspace-chrome
      [title]="t().angebote.title"
      [subtitle]="t().angebote.subtitle"
      [headlineLabel]="t().angebote.totalValue"
      [headlineValue]="pageValue()"
      [filters]="filters()"
      [active]="activeFilter()"
      [state]="chromeState()"
      [errorMessage]="errorMessage() ?? ''"
      [showing]="showingLabel()"
      [hasPrevious]="hasPrevious()"
      [hasNext]="hasNext()"
      [refreshing]="refreshing()"
      [searchLabel]="t().angebote.search"
      [searchTerm]="query().searchTerm ?? ''"
      (searchChange)="applySearch($event)"
      (filterChange)="applyFilter($event)"
      (pageChange)="goToPage($event)"
      (reload)="load()"
    >
      <div class="rt-table-wrap">
        <table class="rt-table rt-table--cards">
          <thead>
            <tr>
              <th>{{ t().angebote.columns.number }}</th>
              <th>{{ t().angebote.columns.customer }}</th>
              <th>{{ t().angebote.columns.status }}</th>
              <th class="rt-numeric">{{ t().angebote.columns.net }}</th>
              <th class="rt-numeric">{{ t().angebote.columns.gross }}</th>
              <th class="rt-numeric">{{ t().angebote.columns.created }}</th>
            </tr>
          </thead>
          <tbody>
            @for (angebot of rows(); track angebot.id) {
              <tr>
                <td>
                  <a class="row-link" [routerLink]="['/angebote', angebot.id]">{{
                    angebot.angebotNumber
                  }}</a>
                </td>
                <td [attr.data-label]="t().angebote.columns.customer">{{ angebot.leadName }}</td>
                <td [attr.data-label]="t().angebote.columns.status">
                  <app-status-chip kind="angebot" [value]="angebot.status" />
                  @if (waitingDays(angebot); as days) {
                    <span class="rt-table__alert">{{ i18n.format(t().angebote.waiting, days) }}</span>
                  }
                </td>
                <td class="rt-numeric" [attr.data-label]="t().angebote.columns.net">
                  {{ angebot.netTotal | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
                </td>
                <td class="rt-numeric strong" [attr.data-label]="t().angebote.columns.gross">
                  {{ angebot.grossTotal | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
                </td>
                <td class="rt-numeric rt-when" [attr.data-label]="t().angebote.columns.created">
                  {{ angebot.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </app-workspace-chrome>
  `,
  styles: `
    .strong {
      font-weight: 650;
    }
    /* A link in the first cell rather than a click handler on the row: a quote is a destination, and
       a destination should be openable in a new tab and reachable by keyboard. */
    .row-link {
      color: var(--rt-road);
      font-weight: 650;
      text-decoration: none;
    }
    .row-link:hover {
      text-decoration: underline;
    }
  `,
})
export class AngebotePage extends WorkspacePage<AngebotListItemDto> {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);

  protected override readonly flags = ['followUpDue', 'awaitingProject'];

  private readonly isAdmin = computed(() => this.auth.role() === 'admin');

  /** The two flags come right after "all": they are the lists somebody has to act on. */
  protected readonly filters = computed<readonly FilterOption[]>(() => [
    { value: null, label: this.t().filters.allStatuses },
    { value: 'followUpDue', label: this.t().angebote.filterFollowUp },
    // Only the office turns a quote into a project (§5).
    ...(this.isAdmin() ? [{ value: 'awaitingProject', label: this.t().angebote.filterAwaitingProject }] : []),
    ...ANGEBOT_STATUSES.map((status) => ({
      value: status,
      label: this.t().angebote.status[status],
    })),
  ]);

  /** Days a sent quote has gone unanswered, from the point where somebody should ask. */
  protected waitingDays(angebot: AngebotListItemDto): number | null {
    if (angebot.status !== 'Sent' || !angebot.sentAt) {
      return null;
    }
    const days = daysSince(angebot.sentAt);
    return days >= FOLLOW_UP_DAYS ? days : null;
  }

  /**
   * The gross value of **this page**, not of the whole filtered set.
   *
   * A whole-set total would need its own aggregate endpoint; summing the page and labelling it as
   * the company's quote volume would be a wrong number of exactly the kind a cockpit exists to
   * avoid. The Cockpit's own figure comes from the receivables/quote reads instead.
   */
  protected readonly pageValue = computed(() => {
    const total = this.rows().reduce((sum, row) => sum + row.grossTotal, 0);
    return new Intl.NumberFormat(this.locale(), {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(total);
  });

  constructor() {
    super();
    this.initialise();
  }

  protected fetch({ status, flag, searchTerm, page }: ListQuery): Observable<PagedResult<AngebotListItemDto>> {
    return this.api.angebote({
      status: (status as AngebotStatusDto | null) ?? undefined,
      followUpDue: flag === 'followUpDue' || undefined,
      awaitingProject: flag === 'awaitingProject' || undefined,
      searchTerm,
      page,
      pageSize: this.pageSize,
    });
  }
}
