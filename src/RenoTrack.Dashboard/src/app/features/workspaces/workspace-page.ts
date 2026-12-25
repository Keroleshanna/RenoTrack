import { DestroyRef, Directive, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { EMPTY, Observable, Subject, catchError, switchMap, tap } from 'rxjs';

import { PagedResult, SEARCH_TERM_MAX } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { I18n } from '../../core/i18n/i18n';

export type ListState<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly page: PagedResult<T> }
  | { readonly kind: 'error'; readonly error: unknown };

/** What a list is asked for: exactly what its address says. */
export interface ListQuery {
  readonly status: string | null;
  /** A filter that is not a status, such as `overdue`. Never set together with a status. */
  readonly flag: string | null;
  readonly searchTerm: string | undefined;
  readonly page: number;
}

/**
 * The behaviour every list workspace shares: filter, search, page through and report a failure.
 *
 * A directive rather than a service, because each workspace *is* one of these with its own fetch.
 *
 * **The address is the only place a filter lives.** Changing one navigates, and the list loads because
 * the address changed. So a Cockpit figure can link to `/angebote?status=InReview`, a reload and the
 * back button show the same rows, and nothing can keep filtering that the address no longer says.
 */
@Directive()
export abstract class WorkspacePage<T> {
  protected readonly i18n = inject(I18n);
  protected readonly route = inject(ActivatedRoute);
  protected readonly router = inject(Router);
  protected readonly errors = inject(ErrorMessages);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly state = signal<ListState<T>>({ kind: 'loading' });
  protected readonly query = signal<ListQuery>({ status: null, flag: null, searchTerm: undefined, page: 1 });

  /** Rows are on screen and newer ones are on their way: they stay visible, but dimmed. */
  protected readonly refreshing = signal(false);

  protected readonly rows = computed(() => {
    const state = this.state();
    return state.kind === 'ready' ? state.page.items : [];
  });

  protected readonly total = computed(() => {
    const state = this.state();
    return state.kind === 'ready' ? state.page.totalCount : 0;
  });

  protected readonly errorMessage = computed(() => {
    const state = this.state();
    return state.kind === 'error' ? this.errors.for(state.error) : null;
  });

  /** What the chrome shows: an empty page is not a table with no rows. */
  protected readonly chromeState = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') {
      return state.kind;
    }
    return state.page.items.length ? ('ready' as const) : ('empty' as const);
  });

  /** The chosen filter chip: a flag, a status, or `null` for "all". */
  protected readonly activeFilter = computed(() => this.query().flag ?? this.query().status);

  protected readonly pageSize: number = 25;

  protected readonly showingLabel = computed(() => {
    const total = this.total();
    if (total === 0) {
      return '';
    }
    const first = (this.query().page - 1) * this.pageSize + 1;
    const last = Math.min(this.query().page * this.pageSize, total);
    return this.i18n.format(this.t().paging.showing, first, last, total);
  });

  protected readonly hasPrevious = computed(() => this.query().page > 1);
  protected readonly hasNext = computed(() => this.query().page * this.pageSize < this.total());

  /** The names of this list's filters that are not statuses. Each is `?name=true` in the address. */
  protected readonly flags: readonly string[] = [];

  private readonly requests = new Subject<void>();

  /** Each workspace supplies its own fetch; everything else here is shared. */
  protected abstract fetch(query: ListQuery): Observable<PagedResult<T>>;

  protected initialise(): void {
    this.requests
      .pipe(
        // An answer to an older question never lands on top of a newer one.
        switchMap(() =>
          this.fetch(this.query()).pipe(
            tap((page) => this.received(page)),
            catchError((error: unknown) => {
              this.refreshing.set(false);
              this.state.set({ kind: 'error', error });
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const flag = this.flags.find((name) => params.get(name) === 'true') ?? null;
      const page = Number(params.get('page'));

      this.query.set({
        flag,
        status: flag ? null : params.get('status'),
        searchTerm: params.get('q')?.trim().slice(0, SEARCH_TERM_MAX) || undefined,
        page: Number.isInteger(page) && page > 1 ? page : 1,
      });
      this.load();
    });
  }

  protected load(): void {
    if (this.state().kind === 'ready') {
      this.refreshing.set(true);
    } else {
      this.state.set({ kind: 'loading' });
    }
    this.requests.next();
  }

  /** Chooses a chip. It replaces the previous one, so two filters can never apply unseen. */
  protected applyFilter(value: string | null): void {
    const isFlag = value !== null && this.flags.includes(value);
    this.navigate({
      ...Object.fromEntries(this.flags.map((name) => [name, name === value ? 'true' : null])),
      status: isFlag ? null : value,
      page: null,
    });
  }

  protected applySearch(term: string): void {
    this.navigate({ q: term.trim() || null, page: null });
  }

  protected goToPage(delta: number): void {
    const page = this.query().page + delta;
    this.navigate({ page: page > 1 ? page : null });
  }

  private received(page: PagedResult<T>): void {
    this.refreshing.set(false);

    // The last row of the last page is gone (retired, paid, filtered away): show the page before it
    // instead of an empty one.
    const lastPage = Math.max(1, Math.ceil(page.totalCount / this.pageSize));
    if (!page.items.length && this.query().page > lastPage) {
      this.navigate({ page: lastPage > 1 ? lastPage : null });
      return;
    }

    this.state.set({ kind: 'ready', page });
  }

  private navigate(queryParams: Params): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }
}
