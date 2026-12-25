import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { I18n } from '../core/i18n/i18n';
import { LANGUAGES } from '../core/i18n/strings';
import { Auth } from '../core/auth/auth';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { canManageStaffAccounts } from '../features/benutzer/user-capabilities';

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
 * **A sidebar on a desktop, a bar on a phone.** From 900 px the navigation is a fixed white column on
 * the left — workspaces as icon-and-label rows, the account at the foot — so the content keeps the
 * full height and the current workspace is always in view. Below 900 px the same markup becomes a
 * bar: brand and account controls in one row, the workspaces wrapping beneath it, every one visible
 * without a horizontal scroll (D117 browser QA, NEXT_STEPS §8j).
 *
 * **Navigation lists only what a role may actually use.** `Rechnungen` is absent for Bauleitung —
 * `PermissionMatrix.md` §5 gives them no Invoice permission at all, so the link would lead to a 403.
 * That is presentation, not security: the endpoint refuses them regardless (CLAUDE.md §23).
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header class="bar">
      <div class="bar__inner">
        <span class="bar__brand">
          <span class="bar__mark" aria-hidden="true">H</span>
          <span class="bar__brand-name">{{ t().app.name }}</span>
        </span>

        <nav class="bar__nav" [attr.aria-label]="t().nav.mainNavigation">
          <!-- A forced account can reach nothing but its password screen, so it is offered nothing. -->
          @for (item of navItems(); track item.route) {
            <a class="bar__link" [routerLink]="item.route" routerLinkActive="bar__link--active">
              <svg class="bar__icon" viewBox="0 0 24 24" aria-hidden="true">
                @for (d of icons[item.icon]; track $index) {
                  <path [attr.d]="d" />
                }
              </svg>
              <span class="bar__label">{{ item.label }}</span>
            </a>
          }
        </nav>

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
            <a class="bar__account" routerLink="/konto/passwort" routerLinkActive="bar__account--active">
              {{ t().nav.changePassword }}
            </a>
          }

          <button type="button" class="bar__logout" (click)="logout()">{{ t().nav.logout }}</button>
        </div>
      </div>
    </header>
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
      color: #fff;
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

    /*
     * Below 900 px the column becomes a bar: brand and account controls in the first row, the
     * workspaces beneath, wrapping onto as many lines as they need — never scrolling sideways.
     */
    @media (max-width: 899px) {
      .bar {
        box-shadow: var(--rt-shadow-1);
      }
      .bar__inner {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 var(--rt-space-3);
        height: auto;
        padding: 0 var(--rt-space-4);
      }
      .bar__brand {
        height: var(--rt-header-height);
        margin-right: auto;
        padding: 0;
      }
      .bar__mark {
        width: 32px;
        height: 32px;
        border-radius: 10px;
      }
      .bar__account-area {
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-items: center;
        min-width: 0;
        margin-top: 0;
        padding-top: 0;
        border-top: 0;
      }
      .bar__lang {
        padding: 0;
      }
      .bar__user {
        display: none;
      }
      .bar__account,
      .bar__logout {
        padding: 0;
      }
      .bar__nav {
        order: 1;
        flex: 1 0 100%;
        flex-direction: row;
        flex-wrap: wrap;
        padding-bottom: var(--rt-space-3);
      }
      .bar__link {
        gap: 6px;
        padding: 6px 10px;
        font-size: 13px;
      }
      .bar__icon {
        width: 16px;
        height: 16px;
      }
    }
    /*
     * On a phone the wordmark is the one thing that gives way: hidden visually, still read by a
     * screen reader, and the mark still identifies the product.
     */
    @media (max-width: 599px) {
      .bar__brand-name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }
  `,
})
export class AppShell {
  protected readonly i18n = inject(I18n);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly unsaved = inject(UnsavedChanges);

  protected readonly t = this.i18n.t;
  protected readonly lang = this.i18n.lang;
  protected readonly languages = LANGUAGES;
  protected readonly user = this.auth.user;
  protected readonly icons = ICON_PATHS;

  protected readonly roleLabel = computed(() =>
    this.auth.role() === 'admin' ? this.t().roles.admin : this.t().roles.inspector,
  );

  /** The first letters of the first and last name, for the avatar. */
  protected readonly initials = computed(() => {
    const parts = (this.user()?.name ?? '').trim().split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
    return (first + last).toUpperCase();
  });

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

    const items: { label: string; route: string; icon: Icon }[] = [
      { label: t.nav.cockpit, route: '/cockpit', icon: 'cockpit' },
      { label: t.nav.leads, route: '/leads', icon: 'leads' },
      { label: t.nav.inspections, route: '/besichtigungen', icon: 'inspections' },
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

  /** Ends the session in every tab and on the server (D122, D123), once nothing unsaved is lost. */
  protected async logout(): Promise<void> {
    if (!(await this.unsaved.confirmLeave())) {
      return;
    }
    this.auth.logout();
    void this.router.navigateByUrl('/anmelden');
  }
}
