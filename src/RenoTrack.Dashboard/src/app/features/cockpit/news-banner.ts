import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { I18n } from '../../core/i18n/i18n';
import { News } from '../../core/news/news';

/** The first thing to be seen on the Cockpit: what came in since the last look (D160). */
@Component({
  selector: 'app-news-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (news.unseen()) {
      <a class="news" routerLink="/benachrichtigungen">
        <span class="news__count">{{ news.badge() }}</span>
        <span class="news__text">
          <strong>{{ t().news.banner }}</strong>
          <span class="news__parts">
            @if (news.unseenLeads(); as count) {
              <span>{{ i18n.format(t().news.bannerLeads, count) }}</span>
            }
            @if (news.unseenAcceptances(); as count) {
              <span>{{ i18n.format(t().news.bannerAcceptances, count) }}</span>
            }
          </span>
        </span>
        <span class="news__go">{{ t().news.open }} →</span>
      </a>
    }
  `,
  styles: `
    .news {
      display: flex;
      align-items: center;
      gap: var(--rt-space-4);
      margin-bottom: var(--rt-space-5);
      padding: var(--rt-space-4) var(--rt-space-5);
      background: var(--rt-surface-raised);
      border: 2px solid var(--rt-badge);
      border-radius: var(--rt-radius-lg);
      box-shadow: var(--rt-shadow-1);
      color: var(--rt-text);
      text-decoration: none;
    }
    .news:hover .news__go {
      text-decoration: underline;
    }
    .news__count {
      display: grid;
      place-items: center;
      flex: none;
      min-width: 48px;
      height: 48px;
      padding: 0 12px;
      border-radius: 24px;
      background: var(--rt-badge);
      color: #fff;
      font-size: 24px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .news__text {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-width: 0;
    }
    .news__parts {
      display: flex;
      flex-wrap: wrap;
      gap: 0 var(--rt-space-4);
      color: var(--rt-text-muted);
      font-size: 13.5px;
    }
    .news__go {
      flex: none;
      font-weight: 700;
    }
  `,
})
export class NewsBanner {
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly news = inject(News);
}
