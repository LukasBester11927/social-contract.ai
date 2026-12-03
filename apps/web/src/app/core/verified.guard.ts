import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Keep an account that has not confirmed its address out of the private area.
 *
 * Composed after `authGuard` on the same route, never instead of it. This one
 * deliberately says yes to a signed-out visitor: deciding what to do about
 * them is `authGuard`'s job, and having two guards both redirect to two
 * different places is how a visitor ends up in a loop between the login form
 * and the verify screen.
 *
 * @returns True, or a `UrlTree` to the verify screen. No `returnUrl` is
 *   carried: the screen's only exit is verifying, and once that happens
 *   `ConfirmEmail` sends them to the dashboard anyway.
 */
export const verifiedGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!(await auth.ensureRestored())) {
    return true;
  }

  return auth.isVerified() ? true : router.createUrlTree(['/verify-email']);
};
