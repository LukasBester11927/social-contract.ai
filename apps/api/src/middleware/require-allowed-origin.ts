import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { ForbiddenError } from '../errors/http-error';

/** Methods that change nothing, so a forged one gains a caller nothing. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuse a state-changing request whose `Origin` is not one of `CORS_ORIGINS`.
 *
 * Mounted on the auth router, which is where the refresh cookie travels. The
 * cookie is `SameSite=Lax`, and Lax is about sites, not origins: it stops
 * another site and nothing on the same one. On the interim hostnames every
 * Monkey & River app under mnrtesting.co.za is the same site as this API, so
 * a form or a fetch from any of them, or from an XSS in any of them, arrives
 * with the visitor's cookie attached and can log them out or rotate their
 * session. CORS is no help with that: it stops a page reading the answer, not
 * the browser sending the request.
 *
 * A request with no `Origin` at all is let through. Browsers put one on every
 * POST and on every cross-origin request, so its absence means a client that
 * is not a browser, such as Bruno or curl, and those cannot be made to carry
 * somebody else's cookie in the first place.
 *
 * @throws ForbiddenError Passed to `next` when the `Origin` is present and not
 *   allowed, including the literal `null` a sandboxed frame or a privacy
 *   redirect sends.
 */
export const requireAllowedOrigin: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.get('origin');

  if (origin === undefined || env().CORS_ORIGINS.includes(origin)) {
    next();
    return;
  }

  next(
    new ForbiddenError('This request did not come from the Social Contract web app'),
  );
};
