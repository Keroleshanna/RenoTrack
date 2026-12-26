import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { I18n } from '../core/i18n/i18n';
import { News } from '../core/news/news';

/**
 * The red number, as on an app's icon (D160). Nothing at all when there is nothing new.
 *
 * The number alone means nothing when it is read out, so a screen reader hears what it counts.
 */
@Component({
  selector: 'app-news-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (news.unseen(); as unseen) {
      <span class="badge" aria-hidden="true">{{ news.badge() }}</span>
      <span class="rt-visually-hidden">{{ i18n.format(i18n.t().news.badge, unseen) }}</span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .badge {
      display: grid;
      place-items: center;
      flex: none;
      min-width: 23px;
      height: 23px;
      padding: 0 6px;
      border-radius: 12px;
      background: var(--rt-badge);
      color: #fff;
      font-size: 13px;
      font-weight: 800;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      box-shadow: 0 2px 6px rgb(217 45 32 / 45%);
    }
  `,
})
export class NewsBadge {
  protected readonly i18n = inject(I18n);
  protected readonly news = inject(News);
}
