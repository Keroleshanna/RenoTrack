import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, Subject, catchError, of, switchMap } from 'rxjs';

import { GlobalSearchResultDto, PagedResult, SEARCH_TERM_MIN } from '../core/api/contracts';
import { RenoTrackApi } from '../core/api/renotrack-api';
import { I18n } from '../core/i18n/i18n';
import { Dialog } from '../shared/ui/dialog';
import { SearchField } from '../shared/ui/search-field';
import { StatusChip } from '../shared/ui/status-chip';

/** One kind of record in the answer, ready to be shown. */
interface Group {
  readonly heading: string;
  readonly route: string;
  readonly total: number;
  readonly hits: readonly Hit[];
}

interface Hit {
  readonly id: number;
  readonly link: readonly (string | number)[];
  readonly title: string;
  readonly detail: string | null;
  readonly amount: number | null;
  readonly kind: 'lead' | 'angebot' | 'project' | 'invoice';
  readonly status: string;
}

/**
 * One search over customers, quotes, projects and invoices (D134).
 *
 * Somebody on the telephone gives a name, a number or a street, not a workspace. What a role may find is
 * the server's decision: an Inspector's answer holds their own enquiries and quotes, and no invoices.
 */
@Component({
  selector: 'app-global-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, RouterLink, Dialog, SearchField, StatusChip],
  host: {
    '(document:keydown.control.k)': 'openFromKeyboard($event)',
    '(document:keydown.meta.k)': 'openFromKeyboard($event)',
  },
  template: `
    <button type="button" class="trigger" (click)="start()">
      <svg class="trigger__icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.2 16.2 21 21" />
      </svg>
      <span class="trigger__label">{{ t().actions.search }}</span>
      <kbd class="trigger__key" aria-hidden="true">{{ t().search.shortcut }}</kbd>
    </button>

    <app-dialog
      [open]="open()"
      [heading]="t().search.title"
      [description]="t().search.hint"
      [confirmDiscard]="false"
      (closed)="open.set(false)"
    >
      @if (open()) {
        <app-search-field [label]="t().search.label" [value]="term()" (searched)="ask($event)" />

        <div role="status">
          @switch (state()) {
            @case ('tooShort') {
              <p class="rt-caption">{{ i18n.format(t().search.tooShort, min) }}</p>
            }
            @case ('loading') {
              <p class="rt-caption">{{ t().states.loading }}</p>
            }
            @case ('error') {
              <p class="rt-body">{{ t().states.errorTitle }}</p>
              <button type="button" class="rt-button rt-button--small" (click)="ask(term())">
                {{ t().actions.retry }}
              </button>
            }
            @case ('ready') {
              @if (groups().length === 0) {
                <p class="rt-body">{{ i18n.format(t().search.nothing, term()) }}</p>
              }
            }
          }
        </div>

        @if (state() === 'ready') {
          <div class="groups">
            @for (group of groups(); track group.route) {
              <section>
                <h3 class="rt-label group__heading">{{ group.heading }} ({{ group.total }})</h3>
                <ul class="hits">
                  @for (hit of group.hits; track hit.id) {
                    <li>
                      <a class="hit" [routerLink]="hit.link" (click)="open.set(false)">
                        <span class="hit__text">
                          <span class="hit__title">{{ hit.title }}</span>
                          @if (hit.detail) {
                            <span class="hit__detail">{{ hit.detail }}</span>
                          }
                        </span>
                        @if (hit.amount !== null) {
                          <span class="hit__amount">
                            {{ hit.amount | currency: 'EUR' : 'symbol' : '1.2-2' : i18n.locale() }}
                          </span>
                        }
                        <app-status-chip [kind]="hit.kind" [value]="hit.status" />
                      </a>
                    </li>
                  }
                </ul>
                @if (group.total > group.hits.length) {
                  <a
                    class="all"
                    [routerLink]="group.route"
                    [queryParams]="{ q: term() }"
                    (click)="open.set(false)"
                  >
                    {{ i18n.format(t().search.showAll, group.total) }}
                  </a>
                }
              </section>
            }
          </div>
        }
      }

      <button dialogActions type="button" class="rt-button" (click)="open.set(false)">
        {{ t().actions.close }}
      </button>
    </app-dialog>
  `,
  styles: `
    :host {
      display: block;
    }
    .trigger {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 40px;
      margin-bottom: var(--rt-space-3);
      padding: 0 12px;
      background: var(--rt-surface-sunken);
      border: 0;
      border-radius: var(--rt-radius-md);
      color: var(--rt-text-muted);
      font: inherit;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .trigger:hover {
      color: var(--rt-text);
    }
    .trigger__icon {
      flex: none;
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
    }
    .trigger__key {
      margin-left: auto;
      font: inherit;
      font-size: 11.5px;
    }
    .groups {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-5);
      max-height: 55vh;
      overflow-y: auto;
    }
    .group__heading {
      margin-bottom: var(--rt-space-1);
    }
    .hits {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .hit {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      min-height: 48px;
      padding: var(--rt-space-2) var(--rt-space-3);
      border-radius: var(--rt-radius-md);
      color: inherit;
      text-decoration: none;
    }
    .hit:hover,
    .hit:focus-visible {
      background: var(--rt-surface-sunken);
    }
    .hit__text {
      flex: 1;
      min-width: 0;
    }
    .hit__title {
      display: block;
      font-weight: 650;
      overflow-wrap: anywhere;
    }
    .hit__detail {
      display: block;
      overflow: hidden;
      color: var(--rt-text-muted);
      font-size: 12.5px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hit__amount {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .all {
      display: inline-block;
      padding: var(--rt-space-2) var(--rt-space-3);
      color: var(--rt-brand);
      font-size: 13px;
      font-weight: 650;
    }
    /* In the bar of a phone or tablet there is room for the icon only. The name is still read out. */
    @media (max-width: 899px) {
      .trigger {
        justify-content: center;
        width: 44px;
        min-height: 44px;
        margin: 0;
        padding: 0;
      }
      .trigger__key {
        display: none;
      }
      .trigger__label {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
    }
    @media (max-width: 599px) {
      .hit__amount {
        display: none;
      }
    }
  `,
})
export class GlobalSearch {
  private readonly api = inject(RenoTrackApi);

  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly min = SEARCH_TERM_MIN;

  protected readonly open = signal(false);
  protected readonly term = signal('');
  protected readonly state = signal<'idle' | 'tooShort' | 'loading' | 'ready' | 'error'>('idle');
  private readonly result = signal<GlobalSearchResultDto | null>(null);
  private readonly asked = new Subject<string>();

  protected readonly groups = computed<readonly Group[]>(() => {
    const result = this.result();
    if (!result) {
      return [];
    }

    const t = this.t().nav;
    return [
      group(t.leads, '/leads', result.leads, (lead) => ({
        id: lead.id,
        link: ['/leads', lead.id],
        title: lead.name,
        detail: [lead.phone, lead.address].filter(Boolean).join(' · ') || lead.email,
        amount: null,
        kind: 'lead',
        status: lead.status,
      })),
      group(t.angebote, '/angebote', result.angebote, (angebot) => ({
        id: angebot.id,
        link: ['/angebote', angebot.id],
        title: angebot.angebotNumber,
        detail: angebot.leadName,
        amount: angebot.grossTotal,
        kind: 'angebot',
        status: angebot.status,
      })),
      group(t.projects, '/projekte', result.projects, (project) => ({
        id: project.id,
        link: ['/projekte', project.id],
        title: project.customerName,
        detail: project.angebotNumber,
        amount: project.agreedTotal,
        kind: 'project',
        status: project.status,
      })),
      // An invoice is worked on inside its project (D82).
      group(t.invoices, '/rechnungen', result.invoices, (invoice) => ({
        id: invoice.id,
        link: ['/projekte', invoice.projectId],
        title: invoice.invoiceNumber,
        detail: invoice.customerName,
        amount: invoice.grossAmount,
        kind: 'invoice',
        status: invoice.isOverdue ? 'Overdue' : invoice.status,
      })),
    ].filter(({ total }) => total > 0);
  });

  constructor() {
    this.asked
      .pipe(
        // An empty question answers itself, and still replaces the one that was on its way.
        switchMap((term): Observable<GlobalSearchResultDto | null> =>
          term
            ? this.api.search(term).pipe(catchError(() => of(null)))
            : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        this.result.set(result);
        if (this.state() === 'loading') {
          this.state.set(result ? 'ready' : 'error');
        }
      });
  }

  /** `Ctrl`/`Cmd` + `K`, unless another dialog is asking something. */
  protected openFromKeyboard(event: Event): void {
    if (this.open() || document.querySelector('dialog[open]')) {
      return;
    }
    event.preventDefault();
    this.start();
  }

  protected start(): void {
    this.ask('');
    this.open.set(true);
  }

  protected ask(term: string): void {
    const enough = term.length >= SEARCH_TERM_MIN;
    this.term.set(term);
    this.state.set(enough ? 'loading' : term ? 'tooShort' : 'idle');
    this.asked.next(enough ? term : '');
  }
}

function group<T>(
  heading: string,
  route: string,
  page: PagedResult<T> | null,
  toHit: (item: T) => Hit,
): Group {
  return { heading, route, total: page?.totalCount ?? 0, hits: page?.items.map(toHit) ?? [] };
}
