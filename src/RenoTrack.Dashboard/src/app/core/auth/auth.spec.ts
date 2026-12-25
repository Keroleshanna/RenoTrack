import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { Auth, RestoreResult } from './auth';
import { SessionPeers } from './session-peers';
import { fakePeers } from './session-peers.testing';
import { AuthResponseDto } from '../api/contracts';

/**
 * Authentication — the security-sensitive parts of D73.
 *
 * Three properties are worth a test rather than a comment, because each would fail silently:
 *
 * - the access token **never** reaches storage;
 * - concurrent refreshes share **one** request, since a second rotation would present a token the
 *   first one already spent, and reuse revokes the whole chain;
 * - logout clears the refresh token, which is the only thing that makes a client-side-only logout
 *   mean anything at all.
 */
describe('Auth', () => {
  const response: AuthResponseDto = {
    accessToken: 'access-1',
    accessTokenExpiresAt: '2026-08-15T12:15:00Z',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: '2026-08-22T12:00:00Z',
    userId: 7,
    name: 'A. Weber',
    email: 'a.weber@renotrack.test',
    role: 'Admin',
    mustChangePassword: false,
  };

  let auth: Auth;
  let http: HttpTestingController;
  let peers: ReturnType<typeof fakePeers>;

  beforeEach(() => {
    sessionStorage.clear();
    peers = fakePeers();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionPeers, useValue: peers },
      ],
    });

    auth = TestBed.inject(Auth);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function signIn(): void {
    auth.login('a.weber@renotrack.test', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush(response);
  }

  it('signs in and exposes the session', () => {
    signIn();

    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.user()?.name).toBe('A. Weber');
    expect(auth.role()).toBe('admin');
  });

  /**
   * D73's central rule. `localStorage` would leave a week-long credential readable by any injected
   * script and surviving restarts; the access token is not written anywhere at all.
   */
  it('keeps the access token out of both storages and the refresh token in sessionStorage only', () => {
    signIn();

    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');
    expect(localStorage.getItem('renotrack.refresh')).toBeNull();
    expect(JSON.stringify(sessionStorage)).not.toContain('access-1');
    expect(JSON.stringify(localStorage)).not.toContain('access-1');
  });

  /**
   * Concurrent 401s must share one rotation. A second request would present a token the first had
   * already spent — which the server correctly reads as reuse, revoking the entire chain.
   */
  it('shares a single refresh between concurrent callers', () => {
    signIn();

    const first = jasmine.createSpy('first');
    const second = jasmine.createSpy('second');
    auth.refresh().subscribe(first);
    auth.refresh().subscribe(second);

    // One request, not two.
    http.expectOne('/api/v1/auth/refresh').flush({ ...response, accessToken: 'access-2' });

    expect(first).toHaveBeenCalledWith('access-2');
    expect(second).toHaveBeenCalledWith('access-2');
  });

  it('ends the session when the refresh token is rejected', () => {
    signIn();

    auth.refresh().subscribe({ error: () => undefined });
    http.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(auth.isAuthenticated()).toBeFalse();
    expect(sessionStorage.getItem('renotrack.refresh')).toBeNull();
  });

  /** Clearing the stored token is the only thing that makes a client-side-only logout meaningful. */
  it('clears the stored refresh token on logout', () => {
    signIn();

    auth.logout();

    expect(auth.isAuthenticated()).toBeFalse();
    expect(auth.user()).toBeNull();
    expect(sessionStorage.getItem('renotrack.refresh')).toBeNull();

    http.expectOne('/api/v1/auth/logout').flush(null);
  });

  it('restores a session from a stored refresh token after a reload', () => {
    sessionStorage.setItem('renotrack.refresh', 'refresh-1');

    let restored: RestoreResult | undefined;
    auth.restore().subscribe((value) => (restored = value));
    http.expectOne('/api/v1/auth/refresh').flush(response);

    expect(restored).toBe('restored');
    expect(auth.role()).toBe('admin');
  });

  /**
   * A stored token the server refuses — revoked by a password change, an Admin's reset or a
   * deactivation (D117) — is an ordinary "no session", never an error: a guard that errors kills the
   * initial navigation and leaves a blank page instead of the sign-in screen (found by browser QA).
   */
  it('reports no session, without erroring, when the stored refresh token is refused', () => {
    sessionStorage.setItem('renotrack.refresh', 'revoked');

    let restored: RestoreResult | undefined;
    let failed = false;
    auth.restore().subscribe({ next: (value) => (restored = value), error: () => (failed = true) });
    http.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toBeFalse();
    expect(restored).toBe('none');
    expect(auth.isAuthenticated()).toBeFalse();
    expect(sessionStorage.getItem('renotrack.refresh')).toBeNull();
  });

  it('reports no session when nothing is stored, without calling the server', () => {
    let restored: RestoreResult | undefined;
    auth.restore().subscribe((value) => (restored = value));

    expect(restored).toBe('none');
  });

  /**
   * Fails secure, mirroring `LeadsController.RequestingInspectorId()`: `admin` is the wider role, so
   * anything unrecognised must land on the narrower one rather than being granted the wider.
   */
  it('treats an unrecognised role as the narrower one', () => {
    auth.login('x@y.z', 'pw').subscribe();
    http
      .expectOne('/api/v1/auth/login')
      .flush({ ...response, role: 'Gärtner' as unknown as 'Admin' });

    expect(auth.role()).toBe('inspector');
  });

  // ---- Forced password change (D117) ------------------------------------------------------------

  it('carries the forced-change flag from login into the session', () => {
    auth.login('x@y.z', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, mustChangePassword: true });

    expect(auth.mustChangePassword()).toBeTrue();
    expect(auth.user()?.mustChangePassword).toBeTrue();
  });

  it('keeps the flag across a refresh, because the server re-reads it from the account', () => {
    auth.login('x@y.z', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, mustChangePassword: true });

    auth.refresh().subscribe();
    http
      .expectOne('/api/v1/auth/refresh')
      .flush({ ...response, accessToken: 'access-2', mustChangePassword: true });

    expect(auth.mustChangePassword()).toBeTrue();
  });

  /** Fails secure: only an explicit `false` releases the user into the rest of the Dashboard. */
  it('treats a response without the flag as still requiring a change', () => {
    const withoutFlag: { -readonly [K in keyof AuthResponseDto]?: AuthResponseDto[K] } = {
      ...response,
    };
    delete withoutFlag.mustChangePassword;
    auth.login('x@y.z', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush(withoutFlag);

    expect(auth.mustChangePassword()).toBeTrue();
  });

  /**
   * The server revokes every refresh token of the account on a change, this tab's included, and
   * returns a new pair. Keeping the old token would make its next use reuse.
   */
  it('changes the own password, replaces both tokens and lifts the requirement', () => {
    auth.login('x@y.z', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, mustChangePassword: true });

    auth.changeOwnPassword('Temp#Password-1', 'New#Password-22').subscribe();
    const request = http.expectOne('/api/v1/account/password');

    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      currentPassword: 'Temp#Password-1',
      newPassword: 'New#Password-22',
    });

    request.flush({
      ...response,
      accessToken: 'access-3',
      refreshToken: 'refresh-3',
      mustChangePassword: false,
    });

    expect(auth.mustChangePassword()).toBeFalse();
    expect(auth.token).toBe('access-3');
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-3');
  });

  it('never writes a password into either storage', () => {
    auth.login('x@y.z', 'Login#Password-1').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, mustChangePassword: true });
    auth.changeOwnPassword('Login#Password-1', 'New#Password-22').subscribe();
    http.expectOne('/api/v1/account/password').flush({ ...response, mustChangePassword: false });

    const stored = JSON.stringify(sessionStorage) + JSON.stringify(localStorage);
    expect(stored).not.toContain('Login#Password-1');
    expect(stored).not.toContain('New#Password-22');
  });

  it('keeps the session unchanged when the change is refused', () => {
    auth.login('x@y.z', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush({ ...response, mustChangePassword: true });

    auth.changeOwnPassword('wrong', 'New#Password-22').subscribe({ error: () => undefined });
    http
      .expectOne('/api/v1/account/password')
      .flush(
        { status: 400, errors: { CurrentPassword: ['PasswordMismatch'] } },
        { status: 400, statusText: 'Bad Request' },
      );

    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.mustChangePassword()).toBeTrue();
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');
  });

  // ---- Only a refusal ends a session (review finding H2) ----------------------------------------

  for (const [what, status] of [
    ['the connection is gone', 0],
    ['the server fails', 500],
    ['the server is throttling', 429],
  ] as const) {
    it(`keeps the session and the stored token when ${what} during a refresh`, () => {
      signIn();

      let failed = false;
      auth.refresh().subscribe({ error: () => (failed = true) });
      const request = http.expectOne('/api/v1/auth/refresh');
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush(null, { status, statusText: 'x' });
      }

      expect(failed).toBeTrue();
      expect(auth.isAuthenticated()).toBeTrue();
      expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');

      // And the next attempt is a real one, not a replay of the failure.
      auth.refresh().subscribe();
      http.expectOne('/api/v1/auth/refresh').flush(response);
    });
  }

  it('reports an unreachable server as unavailable, not as signed out, and keeps the token', () => {
    sessionStorage.setItem('renotrack.refresh', 'refresh-1');

    let restored: RestoreResult | undefined;
    auth.restore().subscribe((value) => (restored = value));
    http.expectOne('/api/v1/auth/refresh').error(new ProgressEvent('error'));

    expect(restored).toBe('unavailable');
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');
  });

  // ---- One session for all tabs (D122, review finding H3) ---------------------------------------

  it('takes over the session of another open tab instead of asking to sign in', () => {
    peers.answer = lasting({ accessToken: 'from-sibling', refreshToken: 'refresh-9' });

    let restored: RestoreResult | undefined;
    auth.restore().subscribe((value) => (restored = value));

    expect(restored).toBe('restored');
    expect(auth.token).toBe('from-sibling');
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-9');
  });

  /** A duplicated tab carries a copy of the token. Spending it would revoke both tabs. */
  it('asks the other tabs before spending the stored token', () => {
    sessionStorage.setItem('renotrack.refresh', 'copied');
    peers.answer = lasting({ accessToken: 'from-sibling', refreshToken: 'refresh-9' });

    auth.restore().subscribe();

    http.expectNone('/api/v1/auth/refresh');
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-9');
  });

  it('adopts a rotation another tab announced, but never another user’s session', () => {
    signIn();

    peers.sessions.next(lasting({ userId: 8, refreshToken: 'someone-else' }));
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-1');

    peers.sessions.next(lasting({ refreshToken: 'refresh-2' }));
    expect(sessionStorage.getItem('renotrack.refresh')).toBe('refresh-2');
  });

  it('announces its own rotation, so no tab is left holding a spent token', () => {
    signIn();
    auth.refresh().subscribe();
    http.expectOne('/api/v1/auth/refresh').flush({ ...response, refreshToken: 'refresh-2' });

    expect(peers.announced.map((session) => session.refreshToken)).toEqual([
      'refresh-1',
      'refresh-2',
    ]);
  });

  it('signs out when the same user signed out in another tab', () => {
    signIn();
    const left = jasmine.createSpy('left');
    auth.signedOutElsewhere$.subscribe(left);

    peers.ended.next(8);
    expect(auth.isAuthenticated()).toBeTrue();

    peers.ended.next(7);
    expect(auth.isAuthenticated()).toBeFalse();
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('tells the server and the other tabs about a sign-out, and needs neither to succeed', () => {
    signIn();

    auth.logout();

    const request = http.expectOne('/api/v1/auth/logout');
    expect(request.request.body).toEqual({ refreshToken: 'refresh-1' });
    request.error(new ProgressEvent('error'));
    expect(peers.endedUsers).toEqual([7]);
    expect(auth.isAuthenticated()).toBeFalse();
  });

  function lasting(overrides: Partial<AuthResponseDto>): AuthResponseDto {
    const inAnHour = new Date(Date.now() + 3_600_000).toISOString();
    return { ...response, accessTokenExpiresAt: inAnHour, ...overrides };
  }
});
