import {
  HttpErrorResponse,
  type HttpInterceptorFn,
  type HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { isApiErrorBody } from '@social-contracts/shared/api-types';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { API_BASE_URL } from './api-base-url.token';
import { AuthService } from './auth.service';

/**
 * The endpoints that establish a session rather than consume one.
 *
 * A 401 from any of these is the answer, not a stale token: retrying login
 * after a refresh would replay the wrong password, and retrying refresh after
 * a refresh is the double rotation that trips the API's reuse detection.
 * `/auth/me` is deliberately absent, because a 401 there is exactly the case
 * worth retrying.
 */
const SESSION_ENDPOINTS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
];

function isSessionEndpoint(url: string): boolean {
  return SESSION_ENDPOINTS.some((path) => url.includes(path));
}

/**
 * Whether a request is bound for the API rather than some other origin.
 *
 * In the app chain `apiInterceptor` has already made every API URL absolute,
 * but a relative URL is still treated as the API's so this interceptor reads
 * the same on its own. The base must be followed by a path, a query or
 * nothing at all: a bare `startsWith` would let `https://api.example.com`
 * vouch for `https://api.example.com.attacker.net`.
 */
function isApiRequest(url: string, baseUrl: string): boolean {
  if (!/^(https?:)?\/\//i.test(url)) {
    return true;
  }
  if (!url.startsWith(baseUrl)) {
    return false;
  }
  const next = url.charAt(baseUrl.length);
  return next === '' || next === '/' || next === '?';
}

function withToken<T>(req: HttpRequest<T>, token: string | null): HttpRequest<T> {
  return token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
}

/**
 * Attaches the access token and recovers from a single expiry.
 *
 * Registered after `apiInterceptor`, so the URL seen here is already absolute
 * and already credentialed. On a 401 it refreshes once and replays the
 * request with the new token; if the refresh also fails the original error is
 * rethrown, so the caller sees the 401 it would have seen anyway, and
 * `AuthService` has ended the session and sent the visitor to the login
 * screen. There is no retry loop: the replay is not itself retried, because
 * `refresh` has by then either produced a working token or cleared the
 * session.
 *
 * `ACCOUNT_DISABLED` skips the refresh. The API refuses to refresh a suspended
 * account, so the attempt could only fail, and it would cost the login screen
 * the one thing worth telling the visitor, which is why they were signed out.
 *
 * Anything not bound for the API goes out untouched. A signed storage URL
 * carries its own credential in the query string, and S3 refuses a request
 * that also has an `Authorization` header ("Only one auth mechanism
 * allowed"); the header also forces a CORS preflight, and it would hand the
 * access token to an origin with no business seeing it.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url, inject(API_BASE_URL))) {
    return next(req);
  }

  const auth = inject(AuthService);

  return next(withToken(req, auth.token())).pipe(
    catchError((error: unknown) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        isSessionEndpoint(req.url)
      ) {
        return throwError(() => error);
      }

      if (
        isApiErrorBody(error.error) &&
        error.error.error.code === 'ACCOUNT_DISABLED'
      ) {
        void auth.endSession('suspended');
        return throwError(() => error);
      }

      return from(auth.refresh()).pipe(
        switchMap((ok) =>
          ok ? next(withToken(req, auth.token())) : throwError(() => error),
        ),
      );
    }),
  );
};
