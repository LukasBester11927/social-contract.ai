import type { RequestHandler } from 'express';
import { env } from '../config/env';

/**
 * Tells search engines not to index or follow anything the API serves, when
 * `ROBOTS_NOINDEX` is on.
 *
 * A header rather than a robots.txt, because a robots.txt that disallows
 * crawling stops a crawler reading the noindex at all, and a URL it has been
 * linked to can then still be listed bare. Errors carry it too: it is set
 * before any route runs, so a 404 or 500 body is as unlisted as a 200.
 *
 * @returns Middleware, or a pass-through when the flag is off.
 */
export function robotsHeader(): RequestHandler {
  if (!env().ROBOTS_NOINDEX) {
    return (_req, _res, next) => next();
  }

  return (_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  };
}
