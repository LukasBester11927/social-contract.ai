import type { CookieOptions, Response } from 'express';
import { env } from '../config/env';
import { refreshTokenTtlSeconds } from './tokens.service';

/**
 * Attributes for the refresh cookie. Clearing a cookie only works when the
 * attributes match the ones it was set with, so both operations read from
 * here rather than repeating the object.
 *
 * `path` is scoped to the auth routes so the cookie is not attached to the
 * hundreds of ordinary data requests that have no use for it.
 *
 * `sameSite: 'lax'` is correct while the API and web app share a registrable
 * domain, for example api.example.co.za and www.example.co.za, which are
 * cross-origin but same-site. If they ever land on different registrable
 * domains this must become 'none' with secure always on, and that belongs in
 * env.ts as an explicit variable rather than being inferred here.
 */
function baseOptions(): CookieOptions {
  const config = env();

  return {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: `${config.API_PREFIX}/auth`,
    domain: config.REFRESH_COOKIE_DOMAIN,
  };
}

/**
 * Attach a refresh token to the response as the `sc_rt` cookie.
 *
 * @param res The response being built.
 * @param raw The compact JWT from `issueRefreshToken`. This is the only place
 *   it goes; it never appears in a response body.
 * @param persistent False writes a session cookie, which the browser drops
 *   when it closes. That is the whole of what clearing "Stay logged in for 30
 *   days" does: the token inside is still valid for the full refresh TTL, so
 *   the server has nothing extra to enforce and nothing extra to store. The
 *   choice travels in the token's `per` claim so rotation can preserve it.
 */
export function setRefreshCookie(res: Response, raw: string, persistent = true): void {
  res.cookie(env().REFRESH_COOKIE_NAME, raw, {
    ...baseOptions(),
    ...(persistent ? { maxAge: refreshTokenTtlSeconds() * 1000 } : {}),
  });
}

/**
 * Expire the refresh cookie on the client, as part of logout.
 *
 * @param res The response being built.
 */
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(env().REFRESH_COOKIE_NAME, baseOptions());
}

/**
 * Pull the refresh token out of a parsed cookie jar.
 *
 * @param cookies `req.cookies` as cookie-parser leaves it. Typed `unknown`
 *   because the middleware makes no promises about its shape.
 * @returns The raw token, or undefined when the cookie is absent or empty.
 *   Absence is not an error here; the route decides whether it matters.
 */
export function readRefreshCookie(cookies: unknown): string | undefined {
  if (typeof cookies !== 'object' || cookies === null) {
    return undefined;
  }

  const value = (cookies as Record<string, unknown>)[env().REFRESH_COOKIE_NAME];

  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
