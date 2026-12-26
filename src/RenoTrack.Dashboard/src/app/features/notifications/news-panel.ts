import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { NewsDto, NewsItemDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { I18n } from '../../core/i18n/i18n';
import { News } from '../../core/news/news';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/state-panels';

/**
 * What the badge counted, newest first, each one click from the work (D160).
 *
 * Opening it is what "seen" means, as on a phone: the number goes, and the entries stay marked as new
 * until the page is left, so the person still sees which ones they were.
 */
@Component({
  selector: 'app-news-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, EmptyState, ErrorState, Skeleton],
  template: `
    <section class="rt-panel">
      <header class="rt-panel__head">
        <div>
          <h2 class="rt-subtitle">{{ t().news.title }}</h2>
          <p class="rt-panel__sub">{{ t().news.subtitle }}</p>
        </div>
      </header>

      @if (error(); as message) {
        <app-error-state [body]="message" (retry)="load()" />
      } @else if (shown(); as news) {
        @if (news.items.length) {
          <ul class="news">
            @for (item of news.items; track item.kind + item.entityId) {
              <li>
                <a class="item" [class.item--new]="item.isNew" [routerLink]="linkFor(item)">
                  <span class="dot" aria-hidden="true"></span>
                  <span class="what">
                    <span class="title">{{ t().news.kind[item.kind] }}</span>
                    <span class="who">{{ item.customerName }}@if (item.reference) { · {{ item.reference }}}</span>
                  </span>
                  @if (item.isNew) {
                    <span class="new">{{ t().news.new }}</span>
                  }
                  <span class="when rt-when">{{ item.occurredAt | date: t().formats.dateTime : undefined : locale() }}</span>
                </a>
              </li>
            }
          </ul>
        } @else {
          <app-empty-state [title]="t().news.empty" [body]="t().news.emptyBody" />
        }
      } @else {
        <app-skeleton [lineCount]="4" />
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--rt-space-6);
    }
    .news {
      display: grid;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: var(--rt-radius-md);
      color: var(--rt-ink);
      text-decoration: none;
    }
    .item:hover,
    .item--new {
      background: var(--rt-note);
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .item--new .dot {
      background: var(--rt-badge);
    }
    .what {
      display: flex;
      flex: 1 1 200px;
      flex-direction: column;
      min-width: 0;
    }
    .title {
      font-weight: 700;
    }
    .who {
      color: var(--rt-ink-soft);
      font-size: 15px;
      overflow-wrap: anywhere;
    }
    .new {
      padding: 2px 9px;
      border-radius: var(--rt-radius-pill);
      background: var(--rt-badge);
      color: var(--rt-on-dark);
      font-size: 14px;
      font-weight: 700;
    }
    .when {
      font-size: 14px;
      white-space: nowrap;
    }
    @media (max-width: 599px) {
      .item {
        position: relative;
        padding-left: 30px;
      }
      .dot {
        position: absolute;
        top: 18px;
        left: 11px;
      }
      .what {
        flex-basis: 100%;
      }
    }
  `,
})
export class NewsPanel {
  private readonly news = inject(News);
  private readonly errors = inject(ErrorMessages);
  private readonly i18n = inject(I18n);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly shown = signal<NewsDto | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.error.set(null);
    this.news
      .load()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (news) => {
          this.shown.set(news);
          this.news.markSeen(news);
        },
        error: (error: unknown) => this.error.set(this.errors.for(error)),
      });
  }

  protected linkFor(item: NewsItemDto): readonly unknown[] {
    return [item.kind === 'NewLead' ? '/leads' : '/angebote', item.entityId];
  }
}
