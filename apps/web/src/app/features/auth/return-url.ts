/** Where a visitor lands when they did not ask for anywhere in particular. */
const DEFAULT_DESTINATION = '/dashboard';

/**
 * Sanitise the `returnUrl` the auth guard put in the query string.
 *
 * The parameter is attacker-controlled: anyone can send a link to
 * `/login?returnUrl=https://example.test/`, and a form that redirects there
 * after a successful sign-in is an open redirect, which is what makes a
 * phishing page credible. Only a path on this origin is honoured.
 *
 * A leading `//` is rejected along with the obvious schemes, because
 * `//example.test` is a protocol-relative URL: the browser reads it as another
 * host even though it looks like a path and passes a `startsWith('/')` check.
 *
 * @param candidate The raw query parameter, or null when there was none.
 * @returns A same-origin path, falling back to the dashboard.
 */
export function safeReturnUrl(candidate: string | null): string {
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) {
    return DEFAULT_DESTINATION;
  }

  // `/\` is the same trick as `//`: some browsers normalise the backslash to a
  // forward slash and follow it off-origin.
  if (candidate.startsWith('/\\')) {
    return DEFAULT_DESTINATION;
  }

  // A link to `/login?returnUrl=/login` would otherwise send a signed-in
  // visitor from the login screen to the login screen, where `signedInGuard`
  // reads the same parameter and does it again. Compared as a whole segment,
  // so a future `/logins-of-record` is not caught by the same rule.
  if (candidate.split(/[?#]/)[0].replace(/\/$/, '') === '/login') {
    return DEFAULT_DESTINATION;
  }

  return candidate;
}
