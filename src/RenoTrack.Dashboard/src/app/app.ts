import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';

import { AppHeader } from './layout/app-header';
import { I18n } from './core/i18n/i18n';
import { Auth } from './core/auth/auth';
import { Branding } from './core/branding/branding';
import { NO_CONNECTION_ROUTE } from './core/auth/auth-guard';
import { UnsavedChanges } from './core/forms/unsaved-changes';
import { Dialog } from './shared/ui/dialog';
import { Notices, Notifier } from './shared/ui/notifier';
import { WhatsAppShare } from './shared/ui/whatsapp-share';

/**
 * The application shell: a slim header, then the routed workspace.
 *
 * The sign-in stands alone, because a signed-out user has nothing to navigate to.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, AppHeader, Dialog, Notices, WhatsAppShare],
  template: `
    <a class="skip-link" href="#main">{{ t().nav.skipToContent }}</a>

    @if (chrome() === 'header') {
      <app-header />
    }

    <main id="main" class="main" [class.main--bare]="chrome() === 'none'" tabindex="-1">
      <router-outlet />
    </main>

    <!-- Hosted once, above every screen: a write action's confirmation should not depend on which
         screen performed it, and a navigation away must not swallow the acknowledgement. -->
    <app-notices />
    <app-whatsapp-share />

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
      background: var(--rt-surface);
      border-radius: var(--rt-radius-md);
    }
    .skip-link:focus {
      left: var(--rt-space-4);
      top: var(--rt-space-4);
    }
    .main {
      display: block;
      max-width: var(--rt-content-max);
      min-width: 0;
      margin: 0 auto;
      padding: var(--rt-space-4) var(--rt-space-8) var(--rt-space-16);
      outline: none;
    }
    /* The board and the sign-in own their full height. */
    .main--bare {
      max-width: none;
      padding: 0;
    }
    @media (max-width: 1023px) {
      .main:not(.main--bare) {
        padding-inline: var(--rt-space-4);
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

  /** The board carries its own search and menu, because its first row is the day (D162). */
  protected readonly chrome = computed(() => {
    const url = this.url();
    const alone = url.startsWith('/anmelden') || url.startsWith(NO_CONNECTION_ROUTE) || /^\/cockpit(?![^?#])/.test(url);
    return alone || url === '/' ? 'none' : 'header';
  });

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
