import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';

import { AppShell } from './layout/app-shell';
import { I18n } from './core/i18n/i18n';
import { Auth } from './core/auth/auth';
import { Branding } from './core/branding/branding';
import { NO_CONNECTION_ROUTE } from './core/auth/auth-guard';
import { UnsavedChanges } from './core/forms/unsaved-changes';
import { Dialog } from './shared/ui/dialog';
import { Notices, Notifier } from './shared/ui/notifier';

/**
 * The application shell: the navigation, then the routed workspace.
 *
 * The chrome is hidden on the login screen — it is a standalone card, and a signed-out user has
 * nothing to navigate to.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, AppShell, Dialog, Notices],
  template: `
    <a class="skip-link" href="#main">{{ t().nav.skipToContent }}</a>

    <div class="layout" [class.layout--bare]="!showChrome()">
      @if (showChrome()) {
        <app-shell class="layout__nav" />
      }

      <main id="main" class="main" tabindex="-1">
        <div class="main__content" [class.main__content--bare]="!showChrome()">
          <router-outlet />
        </div>
      </main>
    </div>

    <!-- Hosted once, above every screen: a write action's confirmation should not depend on which
         screen performed it, and a navigation away must not swallow the acknowledgement. -->
    <app-notices />

    <app-dialog
      [open]="unsaved.asking()"
      [heading]="t().unsaved.title"
      [description]="t().unsaved.body"
      (closed)="unsaved.decide(false)"
    >
      <ng-container dialogActions>
        <button type="button" class="rt-button rt-button--danger" (click)="unsaved.decide(true)">
          {{ t().unsaved.discard }}
        </button>
        <button type="button" class="rt-button rt-button--primary" (click)="unsaved.decide(false)">
          {{ t().unsaved.keep }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .skip-link {
      position: absolute;
      left: -9999px;
      z-index: 10;
      padding: var(--rt-space-3) var(--rt-space-4);
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-md);
      box-shadow: var(--rt-shadow-2);
    }
    .skip-link:focus {
      left: var(--rt-space-4);
      top: var(--rt-space-4);
    }
    /* From 900 px: a fixed navigation column on the left, the workspace beside it. */
    .layout {
      display: grid;
      grid-template-columns: var(--rt-sidebar-width) minmax(0, 1fr);
      min-height: 100vh;
    }
    .layout--bare {
      display: block;
    }
    .layout__nav {
      position: sticky;
      top: 0;
      height: 100vh;
      overflow-y: auto;
      border-right: 1px solid var(--rt-border);
      background: var(--rt-surface-raised);
    }
    .main {
      display: block;
      min-width: 0;
      outline: none;
    }
    .main__content {
      max-width: var(--rt-content-max);
      margin: 0 auto;
      padding: var(--rt-space-8) var(--rt-space-8) var(--rt-space-16);
    }
    /* The login screen owns its own full-height layout. */
    .main__content--bare {
      max-width: none;
      padding: 0;
    }
    @media (max-width: 899px) {
      .layout {
        display: block;
      }
      .layout__nav {
        position: static;
        height: auto;
        overflow: visible;
        border-right: 0;
      }
      .main__content {
        padding: var(--rt-space-5) var(--rt-space-4)
          calc(var(--rt-tabbar-height) + env(safe-area-inset-bottom) + var(--rt-space-8));
      }
      .main__content--bare {
        padding: 0;
      }
    }
  `,
})
export class App {
  private readonly router = inject(Router);

  protected readonly t = inject(I18n).t;
  protected readonly unsaved = inject(UnsavedChanges);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      // `skipLocationChange` keeps the address on the requested page, so the router's own state is
      // what says which screen is showing.
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly showChrome = computed(
    () => !this.url().startsWith('/anmelden') && !this.url().startsWith(NO_CONNECTION_ROUTE),
  );

  constructor() {
    const notifier = inject(Notifier);
    inject(Branding).load();

    // Signing out in one tab signs out of all of them (D122). A tab left showing data would only
    // fail on its next click, without saying why.
    inject(Auth)
      .signedOutElsewhere$.pipe(takeUntilDestroyed())
      .subscribe(() => {
        notifier.error(this.t().login.signedOutElsewhere);
        void this.router.navigateByUrl('/anmelden');
      });
  }
}
