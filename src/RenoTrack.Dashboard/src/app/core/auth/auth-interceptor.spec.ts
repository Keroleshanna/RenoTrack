import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { ApiError } from '../api/api-error';
import { AuthResponseDto } from '../api/contracts';
import { Auth } from './auth';
import { authInterceptor } from './auth-interceptor';
import { SessionPeers } from './session-peers';
import { fakePeers } from './session-peers.testing';

/**
 * Review finding C1: the first request after the access token ran out ended the session whenever the
 * *replayed* request failed for any reason, so an ordinary 409 cost the user their form and their login.
 */
describe('authInterceptor', () => {
  const session: AuthResponseDto = {
    accessToken: 'old',
    accessTokenExpiresAt: '2026-12-01T12:15:00Z',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: '2026-12-08T12:00:00Z',
    userId: 7,
    name: 'A',
    email: 'a@renotrack.test',
    role: 'Admin',
    mustChangePassword: false,
  };

  let http: HttpClient;
  let server: HttpTestingController;
  let auth: Auth;
  let navigate: jasmine.Spy;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: SessionPeers, useValue: fakePeers() },
      ],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(Auth);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

    auth.login('a@renotrack.test', 'pw').subscribe();
    server.expectOne('/api/v1/auth/login').flush(session);
  });

  afterEach(() => {
    server.verify();
    sessionStorage.clear();
  });

  const unauthorized = { status: 401, statusText: 'Unauthorized' };

  function send(): { error: ApiError | null; done: boolean } {
    const result = { error: null as ApiError | null, done: false };
    http.put('/api/v1/things/1', {}).subscribe({
      next: () => (result.done = true),
      error: (error: ApiError) => (result.error = error),
    });
    server.expectOne('/api/v1/things/1').flush(null, unauthorized);
    return result;
  }

  function refreshed(): void {
    server.expectOne('/api/v1/auth/refresh').flush({ ...session, accessToken: 'new' });
  }

  it('refreshes once and replays the request with the new token', () => {
    const result = send();
    refreshed();

    const replay = server.expectOne('/api/v1/things/1');
    expect(replay.request.headers.get('Authorization')).toBe('Bearer new');
    replay.flush({});
    expect(result.done).toBeTrue();
  });

  for (const [status, kind] of [
    [409, 'conflict'],
    [400, 'validation'],
    [500, 'server'],
  ] as const) {
    it(`keeps the session when the replayed request answers ${status}`, () => {
      const result = send();
      refreshed();
      server.expectOne('/api/v1/things/1').flush(null, { status, statusText: 'x' });

      expect(result.error?.kind).toBe(kind);
      expect(auth.isAuthenticated()).toBeTrue();
      expect(navigate).not.toHaveBeenCalled();
    });
  }

  it('keeps the session when the refresh itself could not reach the server', () => {
    const result = send();
    server.expectOne('/api/v1/auth/refresh').error(new ProgressEvent('error'));

    expect(result.error?.kind).toBe('offline');
    expect(auth.isAuthenticated()).toBeTrue();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('ends the session when the refresh token is refused', () => {
    const result = send();
    server.expectOne('/api/v1/auth/refresh').flush(null, unauthorized);

    expect(result.error?.kind).toBe('unauthenticated');
    expect(auth.isAuthenticated()).toBeFalse();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('ends the session, without a third attempt, when a fresh token is refused too', () => {
    send();
    refreshed();
    server.expectOne('/api/v1/things/1').flush(null, unauthorized);

    expect(auth.isAuthenticated()).toBeFalse();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
