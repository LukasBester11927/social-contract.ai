import { inject } from '@angular/core';
import { Router, type CanMatchFn, type Route, type UrlSegment } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Gate a route behind a session.
 *
 * `CanMatchFn` rather than `canActivate` on purpose: a failed `canMatch` makes
 * the router treat the route as if it were not there, so the lazy chunk is
 * never fetched. An anonymous visitor poking at `/dashboard` therefore does
 * not download the dashboard bundle, which `canActivate` would have loaded
 * before deciding to turn them away.
 *
 * @returns True, or a `UrlTree` to the login screen carrying the path that was
 *   asked for, so the form can send the visitor back there afterwards.
 */
export const authGuard: CanMatchFn = async (_route: Route, segments: UrlSegment[]) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (await auth.ensureRestored()) {
    return true;
  }

  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: `/${segments.map((segment) => segment.path).join('/')}` },
  });
};
