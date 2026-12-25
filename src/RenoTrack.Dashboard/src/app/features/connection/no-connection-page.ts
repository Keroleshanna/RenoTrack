import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { I18n } from '../../core/i18n/i18n';
import { ErrorState } from '../../shared/ui/state-panels';

/**
 * Shown when the application starts, or a new page opens, while the server cannot be reached.
 *
 * It exists because the alternative was the sign-in screen, which is both wrong (the session is
 * intact) and useless (signing in needs the same server). It retries by itself as soon as the browser
 * reports a connection again.
 */
@Component({
  selector: 'app-no-connection-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ErrorState],
  template: `
    <div class="page">
      <app-error-state
        [title]="t().connection.title"
        [body]="t().connection.body"
        [page]="true"
        (retry)="retry()"
      />
    </div>
  `,
  styles: `
    .page {
      display: grid;
      place-items: center;
      min-height: 100vh;
    }
  `,
})
export class NoConnectionPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly t = inject(I18n).t;

  constructor() {
    const retry = (): void => this.retry();
    globalThis.addEventListener('online', retry);
    inject(DestroyRef).onDestroy(() => globalThis.removeEventListener('online', retry));
  }

  protected retry(): void {
    const target = this.route.snapshot.queryParamMap.get('weiter') ?? '/cockpit';
    // The address bar already shows the target, so without `reload` the router sees nothing to do.
    void this.router.navigateByUrl(target, { onSameUrlNavigation: 'reload' });
  }
}
