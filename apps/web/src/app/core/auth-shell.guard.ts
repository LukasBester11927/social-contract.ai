import type { CanMatchFn, Route, UrlSegment } from '@angular/router';

/**
 * Keep the auth shell off the bare `/`.
 *
 * The shell is a `path: ''` parent, and an empty path matches a URL with
 * nothing left in it. So the root was claimed here: the router found neither
 * `login` nor `invitations/:token` to put in the outlet, and rendered
 * `AuthLayout` anyway, which is the showcase panel beside an empty pane. A
 * login screen with no form in it, and it is what an anonymous visitor got
 * at `/` instead of the marketing home, because this shell sits above the
 * public layout and answers first.
 *
 * `privateShellGuard` has the same parent shape and settles it with a
 * `{ path: '', pathMatch: 'full', redirectTo: 'dashboard' }` first child.
 * There is nowhere for this shell to send anybody: both its pages are
 * reached by naming them, and a redirect to `/` from inside it would match
 * this shell again and loop until the router gave up. Declining is the way
 * out, and it costs nothing, because below this the table already knows what
 * `/` means for every kind of visitor.
 *
 * It cannot move below the public site instead. `guestGuard` answers
 * `/login` with a flat redirect to `/dashboard`, which drops the `returnUrl`
 * the visitor was sent to the form with.
 *
 * @returns False only for a URL with no segments left to match. `/login` and
 *   `/invitations/:token` are untouched, and so is every path this shell does
 *   not serve: those still match it, fail to match a child and backtrack,
 *   exactly as before.
 */
export const authShellGuard: CanMatchFn = (_route: Route, segments: UrlSegment[]) =>
  segments.length > 0;
