import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { Auth } from '../core/auth/auth';
import { I18n } from '../core/i18n/i18n';
import { Brand } from '../shared/ui/brand';
import { AppMenu } from './app-menu';
import { GlobalSearch } from './global-search';
import { navigationFor } from './navigation';

/**
 * One slim row above every page except the board, which has its own (D162).
 *
 * The workspaces used all day are one click away on a computer. On a phone there is room for the search
 * and the menu, which holds them all; the company's mark leads back to the board on both.
 */
@Component({
  selector: 'app-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, AppMenu, Brand, GlobalSearch],
  template: `
    <header class="header">
      <a class="home" routerLink="/cockpit"><app-brand /></a>

      @if (tabs().length) {
        <nav class="tabs" [attr.aria-label]="t().nav.mainNavigation">
          @for (item of tabs(); track item.route) {
            <a class="tab" [routerLink]="item.route" routerLinkActive="tab--active" ariaCurrentWhenActive="page">
              {{ item.label }}
            </a>
          }
        </nav>
      }

      <span class="end">
        @if (!auth.mustChangePassword()) {
          <app-global-search />
        }
        <app-menu />
      </span>
    </header>
  `,
  styles: `
    .header {
      display: flex;
      align-items: center;
      gap: 20px;
      max-width: var(--rt-content-max);
      min-height: var(--rt-header-height);
      margin: 0 auto;
      padding: 12px var(--rt-space-8);
    }
    .home {
      flex: 0 1 auto;
      min-width: 44px;
      max-width: 220px;
      color: var(--rt-ink);
      text-decoration: none;
    }
    .tabs {
      display: flex;
      flex: 1 1 auto;
      gap: 2px;
      min-width: 0;
    }
    .tab {
      display: grid;
      place-items: center;
      min-height: 46px;
      padding: 0 15px;
      border-radius: 23px;
      color: var(--rt-ink);
      font-size: 16px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    .tab:hover {
      background: var(--rt-day);
    }
    .tab--active,
    .tab--active:hover {
      background: var(--rt-ink);
      color: var(--rt-on-dark);
      font-weight: 700;
    }
    .end {
      display: flex;
      flex: none;
      align-items: center;
      gap: 10px;
      margin-left: auto;
      --search-width: 52px;
    }
    @media (min-width: 1280px) {
      .end {
        --search-width: 190px;
      }
    }
    @media (max-width: 1023px) {
      .tabs {
        display: none;
      }
      .header {
        padding-inline: var(--rt-space-4);
      }
    }
  `,
})
export class AppHeader {
  protected readonly auth = inject(Auth);
  protected readonly t = inject(I18n).t;

  protected readonly tabs = computed(() =>
    this.auth.mustChangePassword()
      ? []
      : navigationFor(this.auth.role(), this.t()).filter((item) => item.main),
  );
}
