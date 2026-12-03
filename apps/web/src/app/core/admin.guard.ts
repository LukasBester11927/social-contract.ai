import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Keep an account that is not an admin out of the administration screens.
 *
 * Composed after `authGuard`, and it defers the same way `verifiedGuard`
 * does: a signed-out visitor is waved through to be dealt with by the guard
 * whose job that is, rather than having two guards redirect to two different
 * places.
 *
 * A redirect, not a defence. Every `/admin` endpoint checks the role server
 * side from the `role` claim, so this only spares a user who follows a
 * stale link a screen full of failed requests.
 *
 * @returns True, or a `UrlTree` to the dashboard. No `returnUrl`: somebody
 *   without the role will not have it when they come back either.
 */
export const adminGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!(await auth.ensureRestored())) {
    return true;
  }

  return auth.isAdmin() ? true : router.createUrlTree(['/dashboard']);
};
