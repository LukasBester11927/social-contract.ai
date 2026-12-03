import { computed, inject, type Signal } from '@angular/core';
import { AuthService } from './auth.service';

/** What an account-gated button says, and where it goes. */
export interface AccessCta {
  readonly label: string;
  readonly path: string;
}

/**
 * The destination and wording for a button that leads to data only a
 * signed-in client can open.
 *
 * The marketing pages advertise dashboards and reports that live behind the
 * portal. Pointing every one of those buttons at `/dashboard` and letting
 * `authGuard` turn the anonymous ones away would work, but it labels the
 * button a lie: somebody with no session presses "Open in the portal" and
 * lands on a login form. So the label and the destination are decided
 * together, and in one place rather than in a ternary copied across the
 * awards, explore, publications and services pages.
 *
 * `SiteHeader` is what makes this answerable on a public page: it calls
 * `ensureRestored` on construction, so by the time a visitor has scrolled to
 * one of these buttons the session is known. Until it resolves the signed-out
 * wording shows, which is the right way round: it sends the visitor to a form
 * that signs them in and then forwards them on.
 *
 * Call it from a field initialiser. It injects, so it needs an injection
 * context.
 *
 * @param signedIn Wording for a visitor who already has a session.
 * @param signedOut Wording for everybody else.
 * @returns A signal that flips when the session is restored or ends.
 */
export function accessCta(signedIn: string, signedOut: string): Signal<AccessCta> {
  const auth = inject(AuthService);

  return computed(() =>
    auth.isAuthenticated()
      ? { label: signedIn, path: '/dashboard' }
      : { label: signedOut, path: '/login' },
  );
}
