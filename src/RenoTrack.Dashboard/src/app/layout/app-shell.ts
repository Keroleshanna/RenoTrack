import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { I18n } from '../core/i18n/i18n';
import { LANGUAGES } from '../core/i18n/strings';
import { Auth } from '../core/auth/auth';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { Brand } from '../shared/ui/brand';
import { initials } from '../shared/ui/initials';
import { GlobalSearch } from './global-search';
import { NewsBadge } from './news-badge';
import { ICON_PATHS, MAIN_ITEMS, NavItem, navigationFor } from './navigation';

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
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, Brand, GlobalSearch, NewsBadge],
  host: { '(document:keydown.escape)': 'moreOpen.set(false)' },
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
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

  // While a password change is required the server refuses every business endpoint (D117), and the
  // guards send every route back to the password screen, so the bar offers no workspaces.
  protected readonly navItems = computed(() =>
    this.auth.mustChangePassword() ? [] : navigationFor(this.auth.role(), this.t()),
  );

  protected readonly mainItems = computed(() => this.navItems().slice(0, MAIN_ITEMS));
  protected readonly moreItems = computed(() => this.navItems().slice(MAIN_ITEMS));

  protected readonly newsItem = computed(() => this.navItems().find((item) => item.news) ?? null);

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
