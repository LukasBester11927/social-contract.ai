import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Hold a verified account at the onboarding form until it has been filled in.
 *
 * Third in the chain on `/dashboard`, after `authGuard` and `verifiedGuard`,
 * and it defers to both for the same reason `verifiedGuard` defers to
 * `authGuard`: a guard that redirects a visitor another guard has already
 * turned away is how a redirect loop starts. Signed out, or signed in but
 * unverified, is somebody else's decision.
 *
 * The answer comes off `user()`, which login, register and refresh all
 * populate, so this costs no request of its own.
 */
export const onboardedGuard: CanMatchFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!(await auth.ensureRestored()) || !auth.isVerified()) {
    return true;
  }

  return auth.isOnboarded() ? true : router.createUrlTree(['/onboarding']);
};
