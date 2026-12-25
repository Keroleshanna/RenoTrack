import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

import { ErrorMessages } from '../../core/api/error-messages';
import { InspectionDetailDto, UserSummaryDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { addDays, isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';

/** What the plan shows. `null` in the address means the current week. */
type View = 'week' | 'month' | 'overdue';

interface Query {
  readonly view: View;
  /** The Monday of the week shown. Only meaningful for `week`. */
  readonly monday: Date;
  readonly inspectorId: number | undefined;
}

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly items: readonly InspectionDetailDto[] }
  | { readonly kind: 'error'; readonly message: string };

/**
 * The Besichtigungen workspace: the operational schedule.
 *
 * **Filtered by a time window rather than paged**, which is the endpoint's own shape: the result is
 * bounded by the range the user picks. Any week can be reached, past ones included, and visits whose
 * day passed without being completed have a view of their own (D127), because no window that starts
 * today can show them.
 *
 * Everything that narrows the plan is in the address, so a Cockpit tile can link to it and the back
 * button works.
 *
 * Scoping is server-side: an Admin sees the whole company's schedule and may narrow it to one person,
 * an Inspector only ever gets their own assignments (`PermissionMatrix.md` §2 marks them "S").
 */
@Component({
  selector: 'app-inspections-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, WorkspaceChrome],
  template: `
    <app-workspace-chrome
      [title]="t().inspections.title"
      [subtitle]="t().inspections.subtitle"
      [headlineLabel]="t().inspections.count"
      [headlineValue]="count()"
      [filters]="chips()"
      [filterLegend]="t().filters.legend"
      [active]="activeChip()"
      [state]="chromeState()"
      [errorMessage]="errorMessage()"
      [emptyTitle]="query().view === 'overdue' ? t().inspections.noneOverdue : t().inspections.noneInRange"
      [emptyBody]="query().view === 'overdue' ? t().inspections.noneOverdueBody : t().inspections.noneInRangeBody"
      [paged]="false"
      (filterChange)="choose($event)"
      (reload)="load()"
    >
      <div chromeFilters class="controls">
        @if (query().view === 'week') {
          <div class="weeks" role="group" [attr.aria-label]="t().inspections.weekNavigation">
            <button type="button" class="rt-button" (click)="moveWeek(-1)" [attr.aria-label]="t().inspections.previousWeek">
              ‹
            </button>
            <span class="weeks__label" aria-live="polite">
              {{ query().monday | date: t().formats.date : undefined : locale() }} –
              {{ sunday() | date: t().formats.date : undefined : locale() }}
            </span>
            <button type="button" class="rt-button" (click)="moveWeek(1)" [attr.aria-label]="t().inspections.nextWeek">
              ›
            </button>
          </div>
        }
        @if (isAdmin() && inspectors().length) {
          <label class="who">
            <span class="rt-visually-hidden">{{ t().inspections.columns.inspector }}</span>
            <select class="rt-input" (change)="chooseInspector($event)">
              <option value="" [selected]="!query().inspectorId">{{ t().inspections.everyone }}</option>
              @for (person of inspectors(); track person.id) {
                <option [value]="person.id" [selected]="person.id === query().inspectorId">{{ person.name }}</option>
              }
            </select>
          </label>
        }
      </div>

      @for (day of days(); track day.key) {
        <div class="day">
          <h2 class="day__label">
            {{ day.date | date: t().formats.weekday : undefined : locale() }}
          </h2>
          @for (item of day.items; track item.id) {
            <a
              class="visit"
              [class.visit--done]="item.completedAt"
              [routerLink]="['/besichtigungen', item.id]"
            >
              <span class="visit__time">
                {{ item.scheduledAt | date: t().formats.time : undefined : locale() }}
              </span>
              <span class="visit__body">
                <span class="visit__customer">{{ item.leadName }}</span>
                <span class="visit__address">{{ item.leadAddress ?? item.leadPhone }}</span>
                @if (isAdmin()) {
                  <span class="visit__address">{{ item.inspectorName }}</span>
                }
              </span>
              <span class="visit__meta">
                @if (item.photoCount > 0) {
                  <span>
                    {{ item.photoCount }}
                    {{ item.photoCount === 1 ? t().inspections.photo : t().inspections.photos }}
                  </span>
                }
                @if (query().view === 'overdue') {
                  <span class="visit__late">{{ i18n.format(t().inspections.overdueSince, daysLate(item)) }}</span>
                } @else {
                  <span class="visit__status">
                    {{ item.completedAt ? t().inspections.done : t().inspections.open }}
                  </span>
                }
              </span>
            </a>
          }
        </div>
      }
    </app-workspace-chrome>
  `,
  styles: `
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--rt-space-3);
      margin-bottom: var(--rt-space-5);
    }
    .controls:empty {
      display: none;
    }
    .weeks {
      display: flex;
      max-width: 100%;
      align-items: center;
      gap: var(--rt-space-3);
    }
    .weeks__label {
      flex: 1 1 190px;
      font-weight: 650;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .who {
      margin-left: auto;
    }
    .visit__late {
      color: var(--rt-danger);
      font-weight: 650;
    }
    .day + .day {
      margin-top: var(--rt-space-5);
    }
    .day__label {
      margin: 0 0 var(--rt-space-3);
      color: var(--rt-text-muted);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    /* A whole-row link: an appointment is a destination — the on-site screen (C3) — so it is a real
       anchor rather than a click handler, and stays openable in a new tab and reachable by keyboard. */
    .visit {
      display: grid;
      grid-template-columns: 56px 1fr auto;
      align-items: center;
      gap: var(--rt-space-4);
      padding: var(--rt-space-3) var(--rt-space-2);
      border-bottom: 1px solid var(--rt-border);
      border-radius: var(--rt-radius-sm);
      color: inherit;
      text-decoration: none;
    }
    .visit:hover {
      background: var(--rt-surface-sunken);
    }
    /* A completed visit stays on the plan, and recedes through weight, not opacity: it must stay readable. */
    .visit--done .visit__time,
    .visit--done .visit__customer {
      color: var(--rt-text-muted);
      font-weight: 500;
    }
    .visit__time {
      font-size: 13.5px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--rt-brand);
    }
    .visit__body {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .visit__customer {
      font-size: 13.5px;
      font-weight: 600;
    }
    .visit__address {
      color: var(--rt-text-muted);
      font-size: 12px;
    }
    .visit__meta {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      color: var(--rt-text-muted);
      font-size: 11.5px;
    }
    .visit__status {
      font-weight: 650;
    }
    @media (max-width: 599px) {
      .visit {
        grid-template-columns: 48px 1fr;
      }
      .visit__meta {
        grid-column: 2;
      }
    }
  `,
})
export class InspectionsPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly errors = inject(ErrorMessages);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly i18n = inject(I18n);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  protected readonly query = signal<Query>(readQuery(this.route.snapshot.queryParams));
  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly inspectors = signal<readonly UserSummaryDto[]>([]);

  private readonly requests = new Subject<Query>();

  protected readonly sunday = computed(() => addDays(this.query().monday, 6));

  protected readonly chips = computed<readonly FilterOption[]>(() => {
    const t = this.t().inspections;
    return [
      { value: 'week', label: t.rangeThisWeek },
      { value: 'nextWeek', label: t.rangeNextWeek },
      { value: 'month', label: t.rangeMonth },
      { value: 'overdue', label: t.rangeOverdue },
    ];
  });

  /** The chip that names what is shown. A week further away has none, and its dates say which it is. */
  protected readonly activeChip = computed(() => {
    const { view, monday } = this.query();
    if (view !== 'week') {
      return view;
    }
    const thisWeek = startOfWeek(new Date());
    return isoDate(monday) === isoDate(thisWeek)
      ? 'week'
      : isoDate(monday) === isoDate(addDays(thisWeek, 7))
        ? 'nextWeek'
        : '';
  });

  protected readonly chromeState = computed(() => {
    const state = this.state();
    return state.kind === 'ready' && !state.items.length ? 'empty' : state.kind;
  });

  protected readonly count = computed(() => {
    const state = this.state();
    return state.kind === 'ready' ? state.items.length.toString() : '–';
  });

  protected readonly errorMessage = computed(() => {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  });

  /** Grouped by calendar day: a list under date headings is a plan, a flat list is a report. */
  protected readonly days = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') {
      return [];
    }

    const groups = new Map<string, { key: string; date: Date; items: InspectionDetailDto[] }>();

    for (const item of state.items) {
      const date = new Date(item.scheduledAt);
      const key = isoDate(date);
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(key, { key, date, items: [item] });
      }
    }

    return [...groups.values()];
  });

  constructor() {
    this.requests
      .pipe(
        // A slower answer to an earlier choice must not replace the one on screen.
        switchMap((query) =>
          this.fetch(query).pipe(
            map((items): State => ({ kind: 'ready', items })),
            catchError((error: unknown) => of<State>({ kind: 'error', message: this.errors.for(error) })),
            startWith<State>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.state.set(state));

    this.route.queryParams.pipe(takeUntilDestroyed()).subscribe((parameters) => {
      this.query.set(readQuery(parameters));
      this.load();
    });

    if (this.isAdmin()) {
      // Without the names the filter is simply not offered; the plan itself does not depend on it.
      this.api
        .staff('Inspector')
        .pipe(catchError(() => of([])))
        .subscribe((staff) => this.inspectors.set(staff));
    }
  }

  protected load(): void {
    this.requests.next(this.query());
  }

  protected choose(chip: string | null): void {
    const thisWeek = startOfWeek(new Date());
    switch (chip) {
      case 'month':
      case 'overdue':
        return this.navigate({ view: chip, week: null });
      case 'nextWeek':
        return this.navigate({ view: null, week: isoDate(addDays(thisWeek, 7)) });
      default:
        return this.navigate({ view: null, week: null });
    }
  }

  protected moveWeek(weeks: number): void {
    this.navigate({ view: null, week: isoDate(addDays(this.query().monday, weeks * 7)) });
  }

  protected chooseInspector(event: Event): void {
    this.navigate({ inspector: (event.target as HTMLSelectElement).value || null });
  }

  protected daysLate(item: InspectionDetailDto): number {
    const day = startOfDay(new Date(item.scheduledAt));
    return Math.round((startOfDay(new Date()).getTime() - day.getTime()) / 86_400_000);
  }

  private navigate(queryParams: Params): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }

  private fetch({ view, monday, inspectorId }: Query) {
    if (view === 'overdue') {
      return this.api.overdueInspections(inspectorId);
    }
    const { from, to } =
      view === 'month' ? rangeBounds('month', new Date()) : { from: monday, to: addDays(monday, 7) };
    return this.api.inspections(from, to, inspectorId);
  }
}

/** The address, read leniently: an unusable value means the current week, never an error page. */
function readQuery(parameters: Params): Query {
  const view = parameters['view'];
  const week = /^\d{4}-\d{2}-\d{2}$/.test(parameters['week'] ?? '') ? new Date(`${parameters['week']}T00:00:00`) : null;
  const inspectorId = Number(parameters['inspector']);

  return {
    view: view === 'month' || view === 'overdue' ? view : 'week',
    monday: startOfWeek(week && !Number.isNaN(week.getTime()) ? week : new Date()),
    inspectorId: Number.isInteger(inspectorId) && inspectorId > 0 ? inspectorId : undefined,
  };
}

export function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/**
 * Midnight on the Monday of `date`'s own week.
 *
 * Monday, not Sunday: this is a German business calendar (ISO-8601), and "this week" has to mean
 * the week the office means. `getDay()` returns 0 for Sunday, which is the end of an ISO week, not
 * the start — the `|| 7` is what maps it to day 7 rather than day 0.
 */
export function startOfWeek(date: Date): Date {
  const start = startOfDay(date);
  return addDays(start, -((start.getDay() || 7) - 1));
}

/**
 * The half-open `[from, to)` window each filter means.
 *
 * **These were rolling windows and that was the bug.** "This week" ran today→+7 and "next 30 days"
 * ran today→+30, so with a single upcoming visit both filters returned the same row and the three
 * chips looked broken. Rolling ranges are a defensible design, but they are not what the labels
 * say, and a filter that does not mean its label is worse than one that is merely coarse.
 *
 * Now: the two week filters are **calendar** weeks, mutually exclusive and adjacent, so a visit
 * falls in exactly one of them. "Next 30 days" stays a rolling window from today, because that is
 * precisely what its label claims — it legitimately overlaps both weeks, and that overlap is the
 * point rather than a defect.
 *
 * `to` is exclusive, matching the API (`ScheduledAt >= from && ScheduledAt < to`), so no visit is
 * double-counted at a boundary and none falls through the gap between two ranges.
 */
export function rangeBounds(range: 'week' | 'nextWeek' | 'month', now: Date): { from: Date; to: Date } {
  const weekStart = startOfWeek(now);

  switch (range) {
    case 'week':
      return { from: weekStart, to: addDays(weekStart, 7) };

    case 'nextWeek':
      return { from: addDays(weekStart, 7), to: addDays(weekStart, 14) };

    case 'month':
      // From today, not from the week start: nobody means "the last four days" by "next 30 days".
      return { from: startOfDay(now), to: addDays(startOfDay(now), 30) };
  }
}
