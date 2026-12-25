import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { I18n } from '../core/i18n/i18n';
import { LANGUAGES } from '../core/i18n/strings';
import { Auth } from '../core/auth/auth';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { initials } from '../shared/ui/initials';
import { canManageStaffAccounts } from '../features/benutzer/user-capabilities';
import { GlobalSearch } from './global-search';

/** A navigation icon, drawn as stroked SVG paths on a 24 px grid. */
type Icon =
  | 'cockpit'
  | 'leads'
  | 'inspections'
  | 'angebote'
  | 'invoices'
  | 'projects'
  | 'catalog'
  | 'notifications'
  | 'users'
  | 'backup';

interface NavItem {
  readonly label: string;
  /** Shown in the bar of a phone, where the full word does not fit. */
  readonly short?: string;
  readonly route: string;
  readonly icon: Icon;
}

/** How many workspaces fit beside each other at the foot of a phone, next to "Mehr". */
const MAIN_ITEMS = 4;

/** The paths of each icon. Kept here, not in an icon font: nine glyphs do not justify a dependency. */
const ICON_PATHS: Record<Icon, string[]> = {
  // A cylinder: the database being saved.
  backup: ['M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3z', 'M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6', 'M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6'],
  cockpit: ['M3 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M14 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z', 'M14 14a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z', 'M3 18a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  leads: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  inspections: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M16 3v4M8 3v4M3 11h18', 'M9 16l2 2 4-4'],
  angebote: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M9 13h6M9 17h4'],
  invoices: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6M9 12h6M9 16h3'],
  projects: ['M3 21h18', 'M5 21V9l7-5 7 5v12', 'M10 21v-6h4v6'],
  catalog: ['M4 19.5A2.5 2.5 0 0 1 6.5 17H20', 'M6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3z', 'M9 8h7'],
  notifications: ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'],
  users: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1'],
};

/**
 * The application's navigation (redesign A).
 *
 * **A sidebar on a desktop, a bar within reach of the thumb on a phone and a tablet.** From 900 px the
 * navigation is a fixed white column. Below that, the four workspaces used all day sit at the foot of the
 * screen, and "Mehr" opens the rest together with the account. The wrapping bar this replaces took up to
 * four rows above every page.
 *
 * The same links serve both layouts, in the same order, so nothing is announced twice.
 *
 * **Navigation lists only what a role may actually use.** `Rechnungen` is absent for Bauleitung, because
 * `PermissionMatrix.md` §5 gives them no Invoice permission: the link would lead to a 403. That is
 * presentation, not security: the endpoint refuses them regardless (CLAUDE.md §23).
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, GlobalSearch],
  host: { '(document:keydown.escape)': 'moreOpen.set(false)' },
  template: `
    <header class="bar">
      <div class="bar__inner">
        <span class="bar__brand">
          <span class="bar__mark" aria-hidden="true">R</span>
          <span class="bar__brand-name">{{ t().app.name }}</span>
        </span>

        @if (!auth.mustChangePassword()) {
          <app-global-search />
        }

        <nav class="bar__nav" [attr.aria-label]="t().nav.mainNavigation">
          <!-- A forced account can reach nothing but its password screen, so it is offered nothing. -->
          @for (item of mainItems(); track item.route) {
            <ng-container [ngTemplateOutlet]="link" [ngTemplateOutletContext]="{ $implicit: item }" />
          }
          <button
            type="button"
            class="bar__link bar__more-button"
            [class.bar__link--active]="inMore()"
            [attr.aria-expanded]="moreOpen()"
            aria-controls="more"
            (click)="moreOpen.set(!moreOpen())"
          >
            <svg class="bar__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span class="bar__label">{{ t().nav.more }}</span>
          </button>
        </nav>

        @if (moreOpen()) {
          <div class="bar__backdrop" aria-hidden="true" (click)="moreOpen.set(false)"></div>
        }

        <div
          id="more"
          class="bar__more"
          [class.bar__more--open]="moreOpen()"
          routerLinkActive
          (isActiveChange)="inMore.set($event)"
        >
          @if (moreItems().length) {
            <nav class="bar__nav bar__nav--more" [attr.aria-label]="t().nav.moreNavigation">
              @for (item of moreItems(); track item.route) {
                <ng-container [ngTemplateOutlet]="link" [ngTemplateOutletContext]="{ $implicit: item }" />
              }
            </nav>
          }

        <div class="bar__account-area">
          <!--
            The language switcher: deliberately small and quiet. It is a preference, not a
            destination, and must not compete with the navigation (D79).
          -->
          <div class="bar__lang" role="group" [attr.aria-label]="t().language.label">
            @for (option of languages; track option) {
              <button
                type="button"
                class="bar__lang-option"
                [class.bar__lang-option--active]="lang() === option"
                [attr.aria-pressed]="lang() === option"
                [attr.lang]="option"
                (click)="i18n.use(option)"
              >
                {{ option === 'de' ? t().language.de : t().language.en }}
              </button>
            }
          </div>

          @if (user(); as user) {
            <span class="bar__user">
              <span class="bar__avatar" aria-hidden="true">{{ initials() }}</span>
              <span class="bar__user-text">
                <span class="bar__user-name">{{ user.name }}</span>
                <span class="bar__user-role">{{ roleLabel() }}</span>
              </span>
            </span>
            <a class="bar__account" routerLink="/konto/passwort" routerLinkActive="bar__account--active" (click)="moreOpen.set(false)">
              {{ t().nav.changePassword }}
            </a>
          }

          <button type="button" class="bar__logout" (click)="logout()">{{ t().nav.logout }}</button>
        </div>
        </div>
      </div>
    </header>

    <ng-template #link let-item>
      <a
        class="bar__link"
        [routerLink]="item.route"
        routerLinkActive="bar__link--active"
        ariaCurrentWhenActive="page"
        (click)="moreOpen.set(false)"
      >
        <svg class="bar__icon" viewBox="0 0 24 24" aria-hidden="true">
          @for (d of iconOf(item); track $index) {
            <path [attr.d]="d" />
          }
        </svg>
        <span class="bar__label" [class.bar__label--long]="item.short">{{ item.label }}</span>
        @if (item.short) {
          <span class="bar__label bar__label--short">{{ item.short }}</span>
        }
      </a>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .bar {
      background: var(--rt-surface-raised);
      color: var(--rt-text);
    }
    .bar__inner {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      height: 100%;
      padding: var(--rt-space-5) var(--rt-space-4);
    }
    .bar__brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 var(--rt-space-2) var(--rt-space-5);
      font-size: 15px;
      font-weight: 800;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }
    .bar__mark {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--rt-accent), #f5a04a);
      color: var(--rt-on-accent);
      font-size: 16px;
      font-weight: 800;
      box-shadow: 0 6px 14px rgb(239 125 26 / 30%);
    }
    .bar__nav {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .bar__link {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: var(--rt-radius-md);
      color: var(--rt-text-muted);
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
      transition:
        background var(--rt-motion-fast) var(--rt-ease),
        color var(--rt-motion-fast) var(--rt-ease);
    }
    .bar__link:hover {
      background: var(--rt-surface-sunken);
      color: var(--rt-text);
    }
    /* The current workspace is a solid navy pill: found at a glance from anywhere on the screen. */
    .bar__link--active,
    .bar__link--active:hover {
      background: var(--rt-brand);
      color: #fff;
      box-shadow: 0 6px 14px rgb(27 47 78 / 22%);
    }
    .bar__label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bar__icon {
      flex: none;
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .bar__account-area {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-3);
      margin-top: auto;
      padding-top: var(--rt-space-4);
      border-top: 1px solid var(--rt-border);
    }
    .bar__lang {
      display: flex;
      gap: 4px;
      padding: 0 var(--rt-space-2);
    }
    .bar__lang-option {
      padding: 3px 10px;
      background: transparent;
      border: 0;
      border-radius: var(--rt-radius-pill);
      color: var(--rt-text-muted);
      font: inherit;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      cursor: pointer;
    }
    .bar__lang-option:hover {
      color: var(--rt-text);
    }
    .bar__lang-option--active {
      background: var(--rt-surface-sunken);
      color: var(--rt-text);
    }
    .bar__user {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 0 var(--rt-space-2);
    }
    .bar__avatar {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #dfe5f0;
      color: var(--rt-brand);
      font-size: 13px;
      font-weight: 700;
    }
    .bar__user-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    .bar__user-name {
      overflow: hidden;
      font-size: 13px;
      font-weight: 700;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bar__user-role {
      color: var(--rt-text-muted);
      font-size: 11.5px;
    }
    .bar__account,
    .bar__logout {
      padding: 0 var(--rt-space-2);
      background: transparent;
      border: 0;
      color: var(--rt-text-muted);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      text-align: left;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
    }
    .bar__account:hover,
    .bar__account--active,
    .bar__logout:hover {
      color: var(--rt-brand);
      text-decoration: underline;
    }

    /* The sidebar shows everything, so the button and the sheet it opens do not exist there. */
    .bar__more-button {
      display: none;
    }
    .bar__more {
      display: contents;
    }
    .bar__nav--more {
      margin-top: calc(var(--rt-space-1) - var(--rt-space-2));
    }

    .bar__label--short {
      display: none;
    }
    @media (max-width: 899px) {
      .bar {
        box-shadow: var(--rt-shadow-1);
      }
      .bar__inner {
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        height: var(--rt-header-height);
        padding: 0 var(--rt-space-4);
      }
      .bar__brand {
        padding: 0;
      }
      .bar__mark {
        width: 32px;
        height: 32px;
        border-radius: 10px;
      }

      .bar__nav:not(.bar__nav--more) {
        position: fixed;
        right: 0;
        bottom: 0;
        left: 0;
        z-index: 15;
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
        gap: 0;
        padding: 4px 4px calc(4px + env(safe-area-inset-bottom));
        background: var(--rt-surface-raised);
        border-top: 1px solid var(--rt-border);
        box-shadow: 0 -4px 16px rgb(20 24 33 / 6%);
      }
      .bar__nav:not(.bar__nav--more) .bar__link {
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        min-height: calc(var(--rt-tabbar-height) - 9px);
        padding: 4px 2px;
        background: transparent;
        border: 0;
        font: inherit;
        font-size: 11px;
        font-weight: 650;
        cursor: pointer;
      }
      .bar__nav:not(.bar__nav--more) .bar__label {
        max-width: 100%;
      }
      .bar__nav:not(.bar__nav--more) .bar__label--long {
        display: none;
      }
      .bar__nav:not(.bar__nav--more) .bar__label--short {
        display: inline;
      }
      .bar__nav:not(.bar__nav--more) .bar__link--active {
        background: var(--rt-surface-sunken);
        color: var(--rt-brand);
        box-shadow: none;
      }
      .bar__more-button {
        display: flex;
      }

      .bar__backdrop {
        position: fixed;
        inset: 0;
        z-index: 13;
        background: rgb(23 26 28 / 45%);
      }
      .bar__more {
        position: fixed;
        right: 0;
        bottom: calc(var(--rt-tabbar-height) + env(safe-area-inset-bottom));
        left: 0;
        z-index: 14;
        display: none;
        max-height: calc(100dvh - var(--rt-tabbar-height) - var(--rt-header-height));
        padding: var(--rt-space-4);
        overflow-y: auto;
        background: var(--rt-surface-raised);
        border-radius: var(--rt-radius-lg) var(--rt-radius-lg) 0 0;
      }
      .bar__more--open {
        display: block;
      }
      .bar__nav--more {
        margin-top: 0;
      }
      .bar__more .bar__link,
      .bar__account,
      .bar__logout {
        min-height: 44px;
      }
      .bar__account,
      .bar__lang-option {
        display: flex;
        align-items: center;
        min-height: 44px;
      }
      .bar__lang-option {
        padding: 0 16px;
      }
      .bar__account-area {
        gap: var(--rt-space-2);
        margin-top: var(--rt-space-3);
      }
    }
  `,
})
export class AppShell {
  protected readonly i18n = inject(I18n);
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly unsaved = inject(UnsavedChanges);

  protected readonly t = this.i18n.t;
  protected readonly lang = this.i18n.lang;
  protected readonly languages = LANGUAGES;
  protected readonly user = this.auth.user;

  protected readonly moreOpen = signal(false);
  /** The current page is one of those behind "Mehr". */
  protected readonly inMore = signal(false);

  protected readonly roleLabel = computed(() =>
    this.auth.role() === 'admin' ? this.t().roles.admin : this.t().roles.inspector,
  );

  /** The first letters of the first and last name, for the avatar. */
  protected readonly initials = computed(() => initials(this.user()?.name ?? ''));

  /**
   * The workspaces this role may actually reach. Invoices are Admin-only (§5), so the link is
   * omitted rather than shown and refused — a dead control implies a capability.
   */
  protected readonly navItems = computed(() => {
    const t = this.t();

    // While a password change is required the server refuses every business endpoint (D117), and
    // the guards send every route back to the password screen — so the bar offers no workspaces.
    if (this.auth.mustChangePassword()) {
      return [];
    }

    const items: NavItem[] = [
      { label: t.nav.cockpit, route: '/cockpit', icon: 'cockpit' },
      { label: t.nav.leads, route: '/leads', icon: 'leads' },
      { label: t.nav.inspections, short: t.nav.inspectionsShort, route: '/besichtigungen', icon: 'inspections' },
      { label: t.nav.angebote, route: '/angebote', icon: 'angebote' },
    ];

    if (this.auth.role() === 'admin') {
      items.push({ label: t.nav.invoices, route: '/rechnungen', icon: 'invoices' });
    }

    items.push({ label: t.nav.projects, route: '/projekte', icon: 'projects' });

    // Both roles browse the Catalog (§6 grants View F/F); only Admin sees the controls inside it.
    items.push({ label: t.nav.catalog, route: '/katalog', icon: 'catalog' });

    // Operational, not commercial, and Admin-only (§9) — so it sits last rather than beside the
    // workspaces, and an Inspector never sees the link at all.
    if (this.auth.role() === 'admin') {
      items.push({ label: t.nav.notifications, route: '/benachrichtigungen', icon: 'notifications' });
    }

    // Account administration last of all: Admin only (§8), and used far less than the workspaces.
    if (canManageStaffAccounts(this.auth.role())) {
      items.push({ label: t.nav.users, route: '/benutzer', icon: 'users' });
    }

    if (this.auth.role() === 'admin') {
      items.push({ label: t.nav.backup, route: '/sicherung', icon: 'backup' });
    }

    return items;
  });

  protected readonly mainItems = computed(() => this.navItems().slice(0, MAIN_ITEMS));
  protected readonly moreItems = computed(() => this.navItems().slice(MAIN_ITEMS));

  protected iconOf(item: NavItem): readonly string[] {
    return ICON_PATHS[item.icon];
  }

  /** Ends the session in every tab and on the server (D122, D123), once nothing unsaved is lost. */
  protected async logout(): Promise<void> {
    this.moreOpen.set(false);
    if (!(await this.unsaved.confirmLeave())) {
      return;
    }
    this.auth.logout();
    void this.router.navigateByUrl('/anmelden');
  }
}
