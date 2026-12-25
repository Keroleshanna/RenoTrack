import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';

import { Auth, isRefused } from './auth';
import { ApiError, toApiError } from '../api/api-error';

/** The anonymous routes. Attaching a bearer token to any of them is meaningless. */
const ANONYMOUS_PATHS = [
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/branding',
];

/**
 * Attaches the bearer token, and turns one 401 into a refresh-and-replay.
 *
 * **The retry is bounded to exactly one attempt.** A 401 on the *replayed* request is not retried:
 * the token was fresh, so a second 401 means the server refuses this caller for a reason a new token
 * cannot fix. Looping there would spend refresh tokens until the chain was revoked.
 *
 * The refresh call itself is excluded entirely — re-presenting a spent refresh token *is* reuse, and
 * reuse revokes every outstanding token for the user (CLAUDE.md §22).
 *
 * Every error leaves here as an `ApiError`, so no screen ever parses `HttpErrorResponse`.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(Auth);
  const router = inject(Router);

  const isAnonymous = ANONYMOUS_PATHS.some((path) => request.url.startsWith(path));

  return next(withToken(request, isAnonymous ? null : auth.token)).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      if (error.status !== 401 || isAnonymous) {
        return throwError(() => toApiError(error));
      }

      const endSession = (): void => {
        auth.discard();
        void router.navigate(['/anmelden'], { queryParams: { weiter: returnTarget(router) } });
      };

      if (!auth.hasStoredRefreshToken) {
        // Nothing left to try: send them to sign in rather than leaving a screen that silently
        // renders nothing.
        endSession();
        return throwError(() => toApiError(error));
      }

      return auth.refresh().pipe(
        // **Before** `switchMap`, so it sees a failed refresh and nothing else. Placed after it, this
        // handler also caught whatever the replayed request answered, and an ordinary 409 or 500 on
        // the first request after the access token ran out ended the session and discarded the form
        // (review finding C1).
        catchError((refreshError: unknown) => {
          if (refreshError instanceof ApiError && !isRefused(refreshError)) {
            // The server could not be asked. The session is intact; the caller reports the failure
            // and the user can simply try again.
            return throwError(() => refreshError);
          }
          endSession();
          return throwError(() => toApiError(error));
        }),
        switchMap((token) =>
          next(withToken(request, token)).pipe(
            catchError((replayError: unknown) => {
              if (!(replayError instanceof HttpErrorResponse)) {
                return throwError(() => replayError);
              }
              if (replayError.status === 401) {
                endSession();
              }
              return throwError(() => toApiError(replayError));
            }),
          ),
        ),
      );
    }),
  );
};

/** Where to continue after signing in again; the sign-in screen itself is never a target. */
function returnTarget(router: Router): string | null {
  return router.url.startsWith('/anmelden') ? null : router.url;
}

function withToken(request: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> {
  return token ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request;
}
