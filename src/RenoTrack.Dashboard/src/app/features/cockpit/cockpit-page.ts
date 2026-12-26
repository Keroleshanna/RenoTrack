import { DOCUMENT, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subject, exhaustMap, filter, fromEvent, interval, merge } from 'rxjs';

import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { FunnelChart } from '../../shared/charts/charts';
import { ReceivablesPanel } from '../../shared/ui/receivables-panel';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { StatusChip } from '../../shared/ui/status-chip';
import { CockpitData } from './cockpit';
import { CockpitModel } from './cockpit-model';
import { NewsBanner } from './news-banner';

/** How old the figures may get while the page is in view. */
export const COCKPIT_REFRESH_MS = 5 * 60_000;

/**
 * The Cockpit — the management view opened first after signing in.
 *
 * One question, answered in about ten seconds: **how is the business doing, and what needs me
 * today.** The reading order is the design:
 *
 * 1. **KPIs** — the state of the business in one row, each tile a link to the work behind it.
 * 2. **What needs you now** — the only part of the page that is *work* rather than information, so
 *    it sits high and carries the single accent on the screen.
 * 3. **From enquiry to order** — how many enquiries stand at each stage, with the money at the stage
 *    the API can actually attribute it to.
 * 4. **Receivables** — what customers owe, split into not yet due and overdue.
 * 5. **Schedule and projects** — what is happening on site.
 *
 * ## Not a Leads screen
 *
 * The Kanban, the filter row and the search live in the Leads workspace, where inventory belongs. A
 * board answers "which item is where"; a cockpit has to answer "where is the business losing money",
 * and a column of cards cannot.
 *
 * ## Real data only
 *
 * Every figure comes from the API. A panel that could not be loaded says so rather than rendering a
 * zero that would read as a fact, and the others stay usable.
 *
 * ## Kept current
 *
 * The page is left open all day, so it reloads quietly every few minutes while somebody can see it, and
 * when they come back to it. The time of the figures is always printed.
 */
@Component({
  selector: 'app-cockpit-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NewsBanner, DatePipe, RouterLink, FunnelChart, ReceivablesPanel, StatusChip, EmptyState, ErrorState, Skeleton],
  templateUrl: './cockpit-page.html',
  styleUrl: './cockpit-page.scss',
})
export class CockpitPage {
  private readonly model = inject(CockpitModel);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly user = this.auth.user;
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  protected readonly data = signal<CockpitData | null>(null);
  protected readonly refreshing = signal(false);

  // Composed here, not when the data arrives: compose() reads the current language, so a switch
  // between DE and EN redraws every label without loading the data again.
  protected readonly cockpit = computed(() => {
    const data = this.data();
    return data ? this.model.compose(data) : null;
  });

  /** A check that failed is not a check that found nothing, so the page says that one is missing. */
  protected readonly backupUnknown = computed(() => this.data()?.backup?.error !== undefined);

  protected readonly subtitle = computed(() =>
    this.isAdmin() ? this.t().cockpit.subtitleAdmin : this.t().cockpit.subtitleInspector,
  );

  /** A greeting that matches the clock — this screen is opened at 6am and at 7pm. */
  protected readonly greeting = computed(() => {
    const hour = (this.data()?.now ?? new Date()).getHours();
    const t = this.t().cockpit;
    return hour < 11 ? t.greetingMorning : hour < 18 ? t.greetingDay : t.greetingEvening;
  });

  private readonly requests = new Subject<void>();

  constructor() {
    const document = inject(DOCUMENT);

    this.requests
      .pipe(
        exhaustMap(() => {
          this.refreshing.set(true);
          return this.model.fetch();
        }),
        takeUntilDestroyed(),
      )
      .subscribe((data) => {
        this.refreshing.set(false);
        this.data.set(data);
      });

    merge(interval(COCKPIT_REFRESH_MS), fromEvent(document, 'visibilitychange'))
      .pipe(
        filter(() => document.visibilityState === 'visible' && this.isStale()),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.load());

    this.load();
  }

  protected load(): void {
    this.requests.next();
  }

  private isStale(): boolean {
    const loadedAt = this.data()?.now.getTime() ?? 0;
    // A second of tolerance: the timer and the loads it starts drift against each other.
    return Date.now() - loadedAt >= COCKPIT_REFRESH_MS - 1_000;
  }
}
