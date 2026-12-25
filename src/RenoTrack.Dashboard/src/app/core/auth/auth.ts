import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  Observable,
  Subject,
  catchError,
  finalize,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
  throwError,
} from 'rxjs';

import { ApiError } from '../api/api-error';
import { AuthResponseDto } from '../api/contracts';
import { SessionPeers } from './session-peers';

export type Role = 'admin' | 'inspector';

/**
 * Whether a session could be brought back.
 *
 * `unavailable` is not a kind of `none`: the server could not be asked, so nothing is known about the
 * token and nothing may be thrown away. Treating it as "signed out" is what logged people out on a
 * building site whenever the phone lost its signal (review finding H2).
 */
export type RestoreResult = 'restored' | 'none' | 'unavailable';

export interface Session {
  readonly userId: number;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
  /**
   * The account must change its password before anything else (D117). Taken from every auth
   * response — login, refresh and the change itself — never set or cleared by the client on its own.
   */
  readonly mustChangePassword: boolean;
}

/**
 * `sessionStorage`, never `localStorage` (**D73**).
 *
 * `localStorage` would leave a credential valid for `RefreshTokenDays` (default 7) readable by any
 * injected script *and* surviving browser restarts — which would also make the client-side-only
 * logout D60 leaves us essentially meaningless. `sessionStorage` dies with the tab.
 */
const REFRESH_TOKEN_KEY = 'renotrack.refresh';

/**
 * Authentication (**D73**).
 *
 * - **The access token lives in memory only**, so no script arriving later can read it back and no
 *   restart resurrects it.
 * - **The refresh token lives in `sessionStorage`**, which is what lets a page reload keep the
 *   session without putting a week-long credential on disk.
 * - **Cookies were rejected for Phase 10**: they would change `AuthController`, add CSRF surface,
 *   and contradict D60's body-returned token. No backend change was made for any of this.
 *
 * ## Exactly one refresh may be in flight
 *
 * Concurrent 401s subscribe to the *same* refresh and replay on success. This is not about
 * protecting the server — `TokenService.RotateAsync` already treats a lost race as a race rather
 * than as reuse — it exists so the losing 401 is not read as "session over".
 *
 * **The refresh request is itself never retried.** Presenting an already-revoked token *is* reuse,
 * and reuse revokes the entire chain.
 *
 * ## Only a refusal ends a session
 *
 * A refresh that is answered with 401 means the token is spent, expired, revoked, or belongs to an
 * inactive account. Every other failure (no connection, a timeout, a 500, a 429) says nothing about
 * the token, so the session and the stored token stay and the next request tries again.
 *
 * ## One session for all tabs of the browser (D122)
 *
 * See `SessionPeers`: a tab asks its siblings before spending a token, and refreshes under a
 * browser-wide lock.
 */
@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly http = inject(HttpClient);
  private readonly peers = inject(SessionPeers);

  /** The response this tab's session came from: what a sibling tab is told when it asks. */
  private held: AuthResponseDto | null = null;

  private readonly endedElsewhere = new Subject<void>();
  /** The user signed out in another tab; the application leaves for the sign-in screen. */
  readonly signedOutElsewhere$ = this.endedElsewhere.asObservable();

  private readonly accessToken = signal<string | null>(null);
  private readonly session = signal<Session | null>(null);

  /** The shared in-flight refresh, or null when none is running. */
  private refreshInFlight: Observable<string> | null = null;

  readonly user = this.session.asReadonly();
  readonly role = computed<Role | null>(() => this.session()?.role ?? null);
  readonly isAuthenticated = computed(() => this.accessToken() !== null);
  readonly mustChangePassword = computed(() => this.session()?.mustChangePassword ?? false);

  constructor() {
    this.peers.answerWith(() => this.held);

    // A sibling rotated the token this tab also holds. Without adopting its result, this tab's copy
    // would be spent and its next use would be reuse.
    this.peers.sessions$.subscribe((session) => {
      if (this.held?.userId === session.userId && isNewer(session, this.held)) {
        this.adopt(session);
      }
    });
    this.peers.ended$.subscribe((userId) => {
      if (this.held?.userId === userId) {
        this.clear();
        this.endedElsewhere.next();
      }
    });
  }

  get token(): string | null {
    return this.accessToken();
  }

  get hasStoredRefreshToken(): boolean {
    return this.readRefreshToken() !== null;
  }

  login(email: string, password: string): Observable<Session> {
    return this.http
      .post<AuthResponseDto>('/api/v1/auth/login', { email, password })
      .pipe(map((response) => this.accept(response)));
  }

  /**
   * Changes the signed-in user's own password (D117).
   *
   * The server revokes **every** refresh token of the account — this tab's included — and answers
   * with a fresh pair, so the response is accepted exactly like a login. Keeping the old refresh
   * token would leave a revoked credential in `sessionStorage`, whose next use is reuse.
   *
   * Neither password is kept anywhere: not in the session, not in storage, not in an error.
   */
  changeOwnPassword(currentPassword: string, newPassword: string): Observable<Session> {
    return this.http
      .put<AuthResponseDto>('/api/v1/account/password', { currentPassword, newPassword })
      .pipe(map((response) => this.accept(response)));
  }

  /**
   * Restores a session after a page reload, or takes over the one another open tab already has.
   *
   * Never errors: the caller is a route guard, and an erroring guard kills the navigation and leaves
   * a blank page (D117 browser QA).
   */
  restore(): Observable<RestoreResult> {
    if (this.accessToken()) {
      return of('restored');
    }
    if (!this.readRefreshToken()) {
      return this.peers.ask(isUsable).pipe(
        map((session) => {
          if (!session) {
            return 'none';
          }
          this.adopt(session);
          return 'restored';
        }),
      );
    }

    return this.refresh().pipe(
      map((): RestoreResult => 'restored'),
      catchError((error: unknown) => of<RestoreResult>(isRefused(error) ? 'none' : 'unavailable')),
    );
  }

  /**
   * Obtains a fresh access token, sharing one request across every concurrent caller.
   *
   * `shareReplay({ refCount: false })` so a late subscriber — a second 401 that arrived while the
   * request was in flight — receives the token rather than triggering a second rotation with a
   * token that has just been spent.
   */
  refresh(): Observable<string> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    if (!this.readRefreshToken()) {
      return throwError(() => new Error('No refresh token available.'));
    }

    this.refreshInFlight = this.peers
      .exclusively(() =>
        this.peers
          .ask((session) => this.wouldReplaceOwn(session))
          .pipe(switchMap((session) => (session ? of(this.adopt(session)) : this.rotate()))),
      )
      .pipe(
        finalize(() => {
          this.refreshInFlight = null;
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );

    return this.refreshInFlight;
  }

  /**
   * Ends the session, here, in the other tabs, and on the server (D123).
   *
   * The local part does not wait for the server: signing out must work without a connection. The
   * request is best effort; if it is lost, the token still expires on its own.
   */
  logout(): void {
    const refreshToken = this.readRefreshToken();
    const userId = this.session()?.userId;

    this.clear();

    if (userId !== undefined) {
      this.peers.announceEnd(userId);
    }
    if (refreshToken) {
      this.http
        .post<void>('/api/v1/auth/logout', { refreshToken })
        .subscribe({ error: () => undefined });
    }
  }

  /** Forgets the session in this tab only: the server has already refused it. */
  discard(): void {
    this.clear();
  }

  private rotate(): Observable<string> {
    return this.http
      .post<AuthResponseDto>('/api/v1/auth/refresh', { refreshToken: this.readRefreshToken() })
      .pipe(
        map((response) => {
          this.accept(response);
          return response.accessToken;
        }),
        tap({
          error: (error: unknown) => {
            if (isRefused(error)) {
              this.clear();
            }
          },
        }),
      );
  }

  /** Whether a sibling's session is a later state of this tab's own. */
  private wouldReplaceOwn(session: AuthResponseDto): boolean {
    if (!isUsable(session)) {
      return false;
    }
    // Right after a reload or a tab duplication nothing is held yet, only the stored token.
    return !this.held || (this.held.userId === session.userId && isNewer(session, this.held));
  }

  private accept(response: AuthResponseDto): Session {
    this.adopt(response);
    this.peers.announce(response);
    return this.session()!;
  }

  /** Takes a session over without announcing it, so two tabs never echo each other. */
  private adopt(response: AuthResponseDto): string {
    this.held = response;
    const session: Session = {
      userId: response.userId,
      name: response.name,
      email: response.email,
      role: roleFrom(response.role),
      // Only an explicit `false` lifts the requirement. A response that omits the field — an older
      // API, a malformed body — keeps the user on the password screen rather than releasing them
      // into screens the server would refuse anyway.
      mustChangePassword: response.mustChangePassword !== false,
    };

    this.accessToken.set(response.accessToken);
    this.session.set(session);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, response.refreshToken);

    return response.accessToken;
  }

  private clear(): void {
    this.held = null;
    this.accessToken.set(null);
    this.session.set(null);
    this.refreshInFlight = null;
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  private readRefreshToken(): string | null {
    return sessionStorage.getItem(REFRESH_TOKEN_KEY);
  }
}

/**
 * The server answered and said no, as opposed to not having answered.
 *
 * In the running application every error has already been through `authInterceptor`, the refresh's own
 * included, so it arrives as an `ApiError` and never as the raw response.
 */
export function isRefused(error: unknown): boolean {
  return (error instanceof ApiError || error instanceof HttpErrorResponse) && error.status === 401;
}

/** A margin, so a token is not taken over in the last seconds of its life. */
const USABLE_FOR_MS = 10_000;

function isUsable(session: AuthResponseDto): boolean {
  return Date.parse(session.accessTokenExpiresAt) - Date.now() > USABLE_FOR_MS;
}

function isNewer(session: AuthResponseDto, than: AuthResponseDto): boolean {
  return Date.parse(session.accessTokenExpiresAt) > Date.parse(than.accessTokenExpiresAt);
}

/**
 * Maps the Identity role name onto the Dashboard's own union.
 *
 * **Fails secure**, mirroring `LeadsController.RequestingInspectorId()`: `Admin` is the wider role,
 * so it is only ever returned by matching it explicitly; anything unrecognised becomes `inspector`,
 * the narrower one. A typo or a future third role therefore under-privileges the UI rather than
 * over-privileging it — and the server enforces the real boundary regardless (CLAUDE.md §23).
 */
function roleFrom(role: string): Role {
  return role === 'Admin' ? 'admin' : 'inspector';
}
