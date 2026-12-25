import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  RedirectCommand,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { Observable, firstValueFrom, isObservable, of } from 'rxjs';

import { AuthResponseDto } from '../api/contracts';
import { Auth } from './auth';
import { SessionPeers } from './session-peers';
import { fakePeers } from './session-peers.testing';
import { PASSWORD_CHANGE_ROUTE, authGuard, passwordChangeGuard, roleGuard } from './auth-guard';

/**
 * The forced password change as the router sees it (D117).
 *
 * Presentation only — the server refuses every business endpoint while the claim is set — but a
 * guard that let a forced account wander would show screens full of 403s, and a guard that
 * redirected the password screen to itself would lock the user out entirely. Both are pinned.
 */
describe('Auth guards', () => {
  const response: AuthResponseDto = {
    accessToken: 'access-1',
    accessTokenExpiresAt: '2026-12-01T12:15:00Z',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: '2026-12-08T12:00:00Z',
    userId: 7,
    name: 'B. Inspektor',
    email: 'b@renotrack.test',
    role: 'Inspector',
    mustChangePassword: false,
  };

  let auth: Auth;
  let router: Router;
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionPeers, useValue: fakePeers() },
      ],
    });
    auth = TestBed.inject(Auth);
    router = TestBed.inject(Router);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function signIn(overrides: Partial<AuthResponseDto> = {}): void {
    auth.login('b@renotrack.test', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, ...overrides });
  }

  async function run(guard: CanActivateFn, url = '/leads'): Promise<boolean | UrlTree> {
    const result = TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
    const value = isObservable(result) ? result : of(result as boolean | UrlTree);
    return (await firstValueFrom(value as Observable<boolean | UrlTree>)) as boolean | UrlTree;
  }

  function path(result: boolean | UrlTree): string {
    return result instanceof UrlTree ? router.serializeUrl(result) : String(result);
  }

  it('lets an ordinary session through', async () => {
    signIn();
    expect(await run(authGuard)).toBeTrue();
  });

  it('sends a forced account from any workspace to the password screen', async () => {
    signIn({ mustChangePassword: true });
    expect(path(await run(authGuard, '/leads'))).toBe(PASSWORD_CHANGE_ROUTE);
    expect(path(await run(authGuard, '/cockpit'))).toBe(PASSWORD_CHANGE_ROUTE);
  });

  it('sends a forced Admin away from Admin-only screens too', async () => {
    signIn({ role: 'Admin', mustChangePassword: true });
    expect(path(await run(roleGuard('admin'), '/benutzer'))).toBe(PASSWORD_CHANGE_ROUTE);
  });

  it('never redirects the password screen to itself', async () => {
    signIn({ mustChangePassword: true });
    expect(await run(passwordChangeGuard, PASSWORD_CHANGE_ROUTE)).toBeTrue();
  });

  it('keeps the password screen open for a voluntary change', async () => {
    signIn();
    expect(await run(passwordChangeGuard, PASSWORD_CHANGE_ROUTE)).toBeTrue();
  });

  it('sends a signed-out visitor of the password screen to sign in', async () => {
    expect(path(await run(passwordChangeGuard, PASSWORD_CHANGE_ROUTE))).toBe(
      '/anmelden?weiter=%2Fkonto%2Fpasswort',
    );
  });

  /**
   * The whole path browser QA found broken, through the real router: a reload restores the route with
   * a refresh token the server has revoked (an Admin's reset, a deactivation). The navigation must end
   * on the sign-in screen, not fail and leave a blank page.
   */
  const guards: readonly (readonly [string, CanActivateFn])[] = [
    ['authGuard', authGuard],
    ['roleGuard', roleGuard('admin')],
    ['passwordChangeGuard', passwordChangeGuard],
  ];
  for (const [name, guard] of guards) {
    it(`redirects to sign in when the stored refresh token is refused on reload (${name})`, async () => {
      router.resetConfig([
        { path: 'anmelden', children: [] },
        { path: 'leads', canActivate: [guard], children: [] },
      ]);
      sessionStorage.setItem('renotrack.refresh', 'revoked');

      const navigation = router.navigateByUrl('/leads');
      await new Promise((resolve) => setTimeout(resolve));
      http
        .expectOne('/api/v1/auth/refresh')
        .flush(null, { status: 401, statusText: 'Unauthorized' });
      await navigation;

      expect(router.url).toBe('/anmelden?weiter=%2Fleads');
      expect(auth.isAuthenticated()).toBeFalse();
      expect(sessionStorage.getItem('renotrack.refresh')).toBeNull();
    });
  }

  it('keeps an Inspector off the Admin-only user management', async () => {
    signIn();
    expect(path(await run(roleGuard('admin'), '/benutzer'))).toBe('/cockpit');
  });

  it('releases the account once the change succeeded', async () => {
    signIn({ mustChangePassword: true });
    auth.changeOwnPassword('Temp#Password-1', 'New#Password-22').subscribe();
    http.expectOne('/api/v1/account/password').flush({ ...response, mustChangePassword: false });

    expect(await run(authGuard, '/leads')).toBeTrue();
  });

  /** Review finding H2: losing the signal used to send people to the sign-in screen. */
  it('shows the no-connection screen, on the same address, when the server cannot be asked', async () => {
    sessionStorage.setItem('renotrack.refresh', 'refresh-1');

    const pending = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/leads/4' } as RouterStateSnapshot),
    ) as Observable<unknown>;
    const result = firstValueFrom(pending);
    http.expectOne('/api/v1/auth/refresh').error(new ProgressEvent('error'));

    const redirect = await result;
    expect(redirect).toBeInstanceOf(RedirectCommand);
    const command = redirect as RedirectCommand;
    expect(router.serializeUrl(command.redirectTo)).toBe('/keine-verbindung?weiter=%2Fleads%2F4');
    expect(command.navigationBehaviorOptions?.skipLocationChange).toBeTrue();
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');
  });
});
