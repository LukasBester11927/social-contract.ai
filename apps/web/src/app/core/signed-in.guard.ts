import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';
import { safeReturnUrl } from '../features/auth/return-url';
import { AuthService } from './auth.service';

/**
 * Keep a visitor who already has a session off the login form.
 *
 * The login screen belongs to neither shell, so neither shell's gate covers
 * it: `privateShellGuard` finds no `login` child and backtracks, and
 * `guestGuard` only turns away an account that has finished every step. An
 * account part-way through signing up therefore used to be shown a form for
 * the account it was already signed into, with a valid token in hand.
 *
 * So the test here is a session and nothing more. Where to send them is not
 * this guard's problem: it hands back the path that was asked for, or the
 * dashboard, and the three step guards on `/dashboard` are what turn that
 * into `/verify-email` or `/onboarding` for an account still missing one.
 * Two hops rather than one, but only one place that knows the order.
 *
 * @returns True for an anonymous visitor, or a `UrlTree` to the sanitised
 *   `returnUrl`. The parameter is read off the in-flight navigation because
 *   `CanMatchFn` is handed segments alone, and `canActivate` would have
 *   fetched the screen's chunk before deciding nobody may see it.
 */
export const signedInGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!(await auth.ensureRestored())) {
    return true;
  }

  const asked = router.getCurrentNavigation()?.extractedUrl.queryParams['returnUrl'];

  return router.parseUrl(safeReturnUrl(typeof asked === 'string' ? asked : null));
};
