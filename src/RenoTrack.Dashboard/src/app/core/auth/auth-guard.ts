import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router, UrlTree } from '@angular/router';
import { map } from 'rxjs';

import { Auth, RestoreResult, Role } from './auth';

/**
 * Route guards mirroring `PermissionMatrix.md`.
 *
 * **A guard is a courtesy to the user, never a security boundary** (CLAUDE.md §23,
 * `Architecture.md` §7.1/§7.3). Every endpoint behind these screens carries its own
 * `[Authorize(Roles = ...)]` and, where the matrix says "S", its own scoping. If this file were
 * deleted the system would still be secure — it would merely be ruder, showing a screen that then
 * failed with a 403.
 *
 * The forced password change (D117) follows the same rule: the server refuses every business
 * endpoint while the account's `pwd_change_required` claim is set. These guards only spare the
 * user the screens that would be refused, by sending them to the one screen that is not.
 */

/** Where an account that must change its password is sent, from every other route. */
export const PASSWORD_CHANGE_ROUTE = '/konto/passwort';

/** Shown when the server could not be asked whether the session is still good. */
export const NO_CONNECTION_ROUTE = '/keine-verbindung';

/**
 * Requires a session, restoring one from the stored refresh token first.
 *
 * The restore matters: on a page reload the access token is gone (it lives in memory by D73) while
 * the refresh token survives. Without this, refreshing the browser would bounce a valid session to
 * the login screen.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);

  return auth.restore().pipe(
    map((result) => {
      if (result !== 'restored') {
        return withoutSession(router, state.url, result);
      }
      return forcedChange(auth, router) ?? true;
    }),
  );
};

/**
 * Requires one of the given roles, on top of the session check.
 *
 * Sends a signed-in user who lacks the role to the Cockpit rather than to the login screen — they
 * are authenticated, so asking them to sign in again would be nonsense.
 */
export function roleGuard(...roles: readonly Role[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(Auth);
    const router = inject(Router);

    return auth.restore().pipe(
      map((result) => {
        if (result !== 'restored') {
          return withoutSession(router, state.url, result);
        }
        const forced = forcedChange(auth, router);
        if (forced) {
          return forced;
        }
        const role = auth.role();
        return role && roles.includes(role) ? true : router.createUrlTree(['/cockpit']);
      }),
    );
  };
}

/**
 * The password screen's own guard: a session, and nothing more.
 *
 * It must not redirect a forced account away from itself, and it must stay reachable for an account
 * that changes its password voluntarily — so it is the one guard that ignores the flag.
 */
export const passwordChangeGuard: CanActivateFn = (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);

  return auth
    .restore()
    .pipe(
      map((result) =>
        result === 'restored' ? true : withoutSession(router, state.url, result),
      ),
    );
};

/**
 * To the sign-in screen when the session is over; to the "no connection" screen when that is simply
 * not known. The latter keeps the address bar on the requested page, so a reload is also a retry.
 */
function withoutSession(
  router: Router,
  url: string,
  result: Exclude<RestoreResult, 'restored'>,
): UrlTree | RedirectCommand {
  const queryParams = { weiter: url };
  return result === 'none'
    ? router.createUrlTree(['/anmelden'], { queryParams })
    : new RedirectCommand(router.createUrlTree([NO_CONNECTION_ROUTE], { queryParams }), {
        skipLocationChange: true,
      });
}

function forcedChange(auth: Auth, router: Router): UrlTree | null {
  return auth.mustChangePassword() ? router.parseUrl(PASSWORD_CHANGE_ROUTE) : null;
}
