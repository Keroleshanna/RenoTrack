import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';

import { I18n } from '../../core/i18n/i18n';
import { SearchField } from '../../shared/ui/search-field';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/state-panels';

/** One filter chip: a status, one of the workspace's flags, or `null` for all. */
export interface FilterOption {
  readonly value: string | null;
  readonly label: string;
}

/**
 * The frame every workspace shares: title, search, filter, result count, states and paging.
 *
 * Extracted because five screens rendering the same frame five ways is exactly how a product starts
 * to feel like five products. The table itself stays in each workspace, because that is the part
 * that genuinely differs.
 */
@Component({
  selector: 'app-workspace-chrome',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, ErrorState, SearchField, Skeleton],
  template: `
    <header class="head">
      <div>
        <h1 class="rt-display">{{ title() }}</h1>
        <p class="rt-body rt-muted head__subtitle">{{ subtitle() }}</p>
      </div>
      <div class="head__end">
        <!--
          The workspace's own primary action, e.g. "New lead". Projected rather than an input, so a
          screen keeps ownership of what the control does and who may see it — the chrome must not
          grow a role opinion.
        -->
        <ng-content select="[chromeActions]" />

        @if (headlineLabel()) {
          <div class="rt-panel__aside">
            <span class="rt-label">{{ headlineLabel() }}</span>
            <span class="rt-panel__aside-value">{{ headlineValue() }}</span>
          </div>
        }
      </div>
    </header>

    <!-- Figures about the whole workspace, between its title and its list. -->
    <ng-content select="[chromeBand]" />

    <section class="rt-panel">
      @if (searchLabel()) {
        <app-search-field
          class="search"
          [label]="searchLabel()"
          [value]="searchTerm()"
          (searched)="searchChange.emit($event)"
        />
      }

      @if (filters().length) {
        <div class="filters" role="group" [attr.aria-label]="filterLegend() || t().filters.status">
          @for (option of filters(); track option.value) {
            <button
              type="button"
              class="filters__chip"
              [class.filters__chip--active]="option.value === active()"
              [attr.aria-pressed]="option.value === active()"
              (click)="filterChange.emit(option.value)"
            >
              {{ option.label }}
            </button>
          }
        </div>
      }

      <!-- Further controls over the list. Outside the states, so an empty result can still be widened. -->
      <ng-content select="[chromeFilters]" />

      @switch (state()) {
        @case ('loading') {
          <app-skeleton [lineCount]="8" />
        }
        @case ('error') {
          <app-error-state [body]="errorMessage()" (retry)="reload.emit()" />
        }
        @case ('empty') {
          <app-empty-state
            [title]="narrowed() ? t().states.noResultsTitle : emptyTitle()"
            [body]="narrowed() ? t().states.noResultsBody : emptyBody()"
          />
        }
        @default {
          <div class="content" [class.content--refreshing]="refreshing()" [attr.aria-busy]="refreshing()">
            <ng-content />
          </div>

          @if (paged()) {
            <footer class="paging">
              <span class="rt-caption" aria-live="polite">{{ showing() }}</span>
              @if (hasPrevious() || hasNext()) {
                <div class="paging__buttons">
                  <button type="button" class="rt-button" [disabled]="!hasPrevious()" (click)="pageChange.emit(-1)">
                    {{ t().paging.previous }}
                  </button>
                  <button type="button" class="rt-button" [disabled]="!hasNext()" (click)="pageChange.emit(1)">
                    {{ t().paging.next }}
                  </button>
                </div>
              }
            </footer>
          }
        }
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      max-width: var(--rt-content-max);
      margin: 0 auto;
      padding-bottom: var(--rt-space-16);
    }
    .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: var(--rt-space-4);
      margin-bottom: var(--rt-space-6);
    }
    .head__subtitle {
      max-width: 72ch;
      margin-top: var(--rt-space-2);
    }
    .head__end {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--rt-space-5);
    }
    .search {
      margin-bottom: var(--rt-space-4);
    }
    /* min-width: a flex item must be allowed to be narrower than the table that scrolls inside it. */
    .content {
      min-width: 0;
      transition: opacity var(--rt-motion-fast) var(--rt-ease);
    }
    .content--refreshing {
      opacity: 0.6;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-2);
      margin-bottom: var(--rt-space-5);
      padding-bottom: var(--rt-space-5);
      border-bottom: 1px solid var(--rt-border);
    }
    /* On a phone the filters are one row to swipe through, not half a screen above the first entry. */
    @media (max-width: 599px) {
      .filters {
        flex-wrap: nowrap;
        overflow-x: auto;
        margin-inline: calc(-1 * var(--rt-space-4));
        padding-inline: var(--rt-space-4);
        scrollbar-width: none;
      }
      .filters__chip {
        flex: none;
      }
    }
    .filters__chip {
      padding: var(--rt-space-2) var(--rt-space-4);
      background: var(--rt-surface-raised);
      border: 1px solid var(--rt-border-strong);
      border-radius: var(--rt-radius-pill);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--rt-text-muted);
      cursor: pointer;
      transition: border-color var(--rt-motion-fast) var(--rt-ease),
        color var(--rt-motion-fast) var(--rt-ease);
    }
    .filters__chip:hover {
      border-color: var(--rt-brand);
      color: var(--rt-brand);
    }
    .filters__chip--active {
      background: var(--rt-brand);
      border-color: var(--rt-brand);
      color: #fff;
    }
    .paging {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--rt-space-4);
      margin-top: var(--rt-space-5);
      padding-top: var(--rt-space-4);
      border-top: 1px solid var(--rt-border);
    }
    .paging__buttons {
      display: flex;
      gap: var(--rt-space-2);
    }
    @media (max-width: 599px) {
      .paging {
        flex-direction: column;
        align-items: stretch;
      }
    }
  `,
})
export class WorkspaceChrome {
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly headlineLabel = input('');
  readonly headlineValue = input('');

  readonly filters = input<readonly FilterOption[]>([]);
  readonly filterLegend = input('');
  readonly active = input<string | null>(null);

  readonly state = input.required<'loading' | 'error' | 'empty' | 'ready'>();
  readonly errorMessage = input('');
  readonly emptyTitle = input<string>();
  readonly emptyBody = input<string>();

  /** False for a view that loads in its own way, such as the Leads board. */
  readonly paged = input(true);
  readonly refreshing = input(false);
  readonly showing = input('');
  readonly hasPrevious = input(false);
  readonly hasNext = input(false);

  /** Set to offer a search field; the text names what it searches. */
  readonly searchLabel = input('');
  readonly searchTerm = input('');

  readonly filterChange = output<string | null>();
  readonly searchChange = output<string>();
  readonly pageChange = output<number>();
  readonly reload = output<void>();

  protected readonly t = inject(I18n).t;

  /** Nothing found because of a filter or a term, which is not the same as nothing there at all. */
  protected readonly narrowed = computed(() => this.active() !== null || this.searchTerm() !== '');
}
