import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Keep a signed-in visitor out of the public marketing site.
 *
 * Sits on the `''` parent that wraps the public pages, which the router only
 * reaches after `privateShellGuard` has declined the same URL. Someone with a
 * finished account therefore never sees the marketing header again: the legal
 * pages they are still entitled to read were matched by the private shell
 * above and render inside the sidenav instead.
 *
 * The condition is the whole of `privateShellGuard`, not just a session, and
 * that is load bearing rather than thorough. An account part-way through
 * verifying is refused by the shell, so if this guard sent it to `/dashboard`
 * on the strength of a session alone it would bounce off the shell, land back
 * here and be sent to `/dashboard` again.
 *
 * @returns True for an anonymous or half-finished visitor, or a `UrlTree` to
 *   the dashboard. No `returnUrl`: there is nothing to come back to.
 */
export const guestGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const isPrivate =
    (await auth.ensureRestored()) && auth.isVerified() && auth.isOnboarded();

  return isPrivate ? router.createUrlTree(['/dashboard']) : true;
};
