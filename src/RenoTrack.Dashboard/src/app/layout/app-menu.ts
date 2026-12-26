import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { Auth } from '../core/auth/auth';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { I18n } from '../core/i18n/i18n';
import { LANGUAGES } from '../core/i18n/strings';
import { Brand } from '../shared/ui/brand';
import { Icon } from '../shared/ui/icons';
import { initials } from '../shared/ui/initials';
import { navigationFor } from './navigation';
import { NewsBadge } from './news-badge';

/**
 * Everything that is not the day's work, behind one button: every workspace, the account, the language.
 *
 * It holds the complete navigation on every page, also where the header shows the main workspaces
 * already, so that there is one place where everything can be found.
 *
 * **It lists only what a role may actually use.** That is presentation, not security: the endpoints
 * refuse an Inspector regardless (CLAUDE.md §23).
 */
@Component({
  selector: 'app-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, Brand, Icon, NewsBadge],
  host: {
    '(document:keydown.escape)': 'dismiss()',
    '(document:click)': 'closeFromOutside($event)',
  },
  template: `
    <button
      #button
      type="button"
      class="button"
      aria-controls="menu"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      <app-icon [name]="open() ? 'close' : 'menu'" />
      <span class="rt-visually-hidden">{{ t().nav.menu }}</span>
      <app-news-badge class="button__badge" />
    </button>

    <div id="menu" class="menu" [hidden]="!open()">
      <app-brand class="brand" />

      @if (items().length) {
        <nav class="links" [attr.aria-label]="t().nav.moreNavigation">
          @for (item of items(); track item.route) {
            <a
              class="link"
              [routerLink]="item.route"
              routerLinkActive="link--active"
              ariaCurrentWhenActive="page"
              (click)="open.set(false)"
            >
              <app-icon [name]="item.icon" />
              <span class="link__label">{{ item.label }}</span>
              @if (item.news) {
                <app-news-badge />
              }
            </a>
          }
        </nav>
      }

      <div class="account">
        @if (user(); as user) {
          <span class="user">
            <span class="avatar" aria-hidden="true">{{ initials() }}</span>
            <span class="user__text">
              <span class="user__name">{{ user.name }}</span>
              <span class="user__role">{{ roleLabel() }}</span>
            </span>
          </span>
        }

        <!-- Small and quiet: a preference, not a destination (D79). -->
        <span class="lang" role="group" [attr.aria-label]="t().language.label">
          @for (option of languages; track option) {
            <button
              type="button"
              class="lang__option"
              [class.lang__option--active]="lang() === option"
              [attr.aria-pressed]="lang() === option"
              [attr.lang]="option"
              (click)="i18n.use(option)"
            >
              {{ option === 'de' ? t().language.de : t().language.en }}
            </button>
          }
        </span>

        @if (user()) {
          <a class="link" routerLink="/konto/passwort" routerLinkActive="link--active" (click)="open.set(false)">
            <app-icon name="key" /><span class="link__label">{{ t().nav.changePassword }}</span>
          </a>
        }
        <button type="button" class="link logout" (click)="logout()">
          <app-icon name="leave" /><span class="link__label">{{ t().nav.logout }}</span>
        </button>
      </div>
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      flex: none;
    }
    .button {
      position: relative;
      display: grid;
      place-items: center;
      width: var(--menu-size, 52px);
      height: var(--menu-size, 52px);
      border: 0;
      border-radius: 50%;
      background: var(--rt-surface);
      color: var(--rt-ink);
      cursor: pointer;
      --icon-size: 24px;
    }
    .button:hover {
      background: var(--rt-day);
    }
    .button__badge ::ng-deep .badge {
      position: absolute;
      top: -5px;
      right: -5px;
    }
    .menu {
      position: absolute;
      top: calc(100% + 10px);
      right: 0;
      z-index: 15;
      width: min(330px, calc(100vw - 32px));
      max-height: calc(100dvh - 100px);
      padding: 14px;
      overflow-y: auto;
      border-radius: 28px;
      background: var(--rt-surface);
      box-shadow: var(--rt-shadow-float);
    }
    .menu[hidden] {
      display: none;
    }
    .brand {
      padding: 8px 12px 14px;
    }
    .links,
    .account {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .account {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 2px solid var(--rt-ground);
    }
    .link {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 46px;
      padding: 0 14px;
      border: 0;
      border-radius: 23px;
      background: none;
      color: var(--rt-ink);
      font: inherit;
      font-size: 17px;
      font-weight: 600;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .link:hover {
      background: var(--rt-note);
    }
    .link--active {
      background: var(--rt-ground);
      font-weight: 800;
    }
    .link__label {
      flex: 1;
    }
    .user {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 6px 10px;
    }
    .avatar {
      display: grid;
      place-items: center;
      flex: none;
      width: 42px;
      height: 42px;
      border-radius: 50%;
      background: var(--rt-team);
      font-weight: 800;
    }
    .user__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    .user__name {
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .user__role {
      color: var(--rt-ink-soft);
      font-size: 15px;
    }
    .lang {
      display: flex;
      gap: 4px;
      margin: 4px 10px;
      padding: 4px;
      border-radius: 24px;
      background: var(--rt-ground);
    }
    .lang__option {
      flex: 1;
      min-height: 40px;
      border: 0;
      border-radius: 20px;
      background: none;
      color: var(--rt-ink-soft);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .lang__option--active {
      background: var(--rt-surface);
      color: var(--rt-ink);
    }
  `,
})
export class AppMenu {
  protected readonly i18n = inject(I18n);
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  protected readonly t = this.i18n.t;
  protected readonly lang = this.i18n.lang;
  protected readonly languages = LANGUAGES;
  protected readonly user = this.auth.user;
  protected readonly open = signal(false);

  protected readonly roleLabel = computed(() =>
    this.auth.role() === 'admin' ? this.t().roles.admin : this.t().roles.inspector,
  );
  protected readonly initials = computed(() => initials(this.user()?.name ?? ''));

  // While a password change is required the server refuses every business endpoint (D117), and the
  // guards send every route back to the password screen, so nothing else is offered.
  protected readonly items = computed(() =>
    this.auth.mustChangePassword() ? [] : navigationFor(this.auth.role(), this.t()),
  );

  protected dismiss(): void {
    if (this.open()) {
      this.open.set(false);
      this.button().nativeElement.focus();
    }
  }

  protected closeFromOutside(event: Event): void {
    if (!event.composedPath().includes(this.host.nativeElement)) {
      this.open.set(false);
    }
  }

  /** Ends the session in every tab and on the server (D122, D123), once nothing unsaved is lost. */
  protected async logout(): Promise<void> {
    this.open.set(false);
    if (!(await this.unsaved.confirmLeave())) {
      return;
    }
    this.auth.logout();
    void this.router.navigateByUrl('/anmelden');
  }
}
