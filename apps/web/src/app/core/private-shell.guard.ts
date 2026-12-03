import { inject } from '@angular/core';
import type { CanMatchFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Match the private shell only for an account that has finished every step.
 *
 * The one guard in the app that never redirects. It sits on the `''` parent
 * that wraps the dashboard and the legal pages, and a false from it has to
 * leave the router free to carry on down the table: the routes below it are
 * where a half-finished account belongs, and a `UrlTree` here would send an
 * unverified visitor to the dashboard the shell has just refused them.
 *
 * It is the exact inverse of `guestGuard`, and the pair has to stay that way.
 * If the shell turned away somebody the public layout also turned away, they
 * would be handed back and forth between the two with nothing to render.
 *
 * @returns True once there is a session, a confirmed address and a profile
 *   row. False, never a redirect: `authGuard`, `verifiedGuard` and
 *   `onboardedGuard` on `/dashboard` further down the table do the
 *   redirecting, and they say which of the three steps is missing.
 */
export const privateShellGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);

  return (await auth.ensureRestored()) && auth.isVerified() && auth.isOnboarded();
};
