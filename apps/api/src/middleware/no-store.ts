import type { RequestHandler } from 'express';

/**
 * Tell browsers, and anything in between, never to keep a copy of the
 * response.
 *
 * Mounted ahead of the routers whose answers are personal: `/auth` hands out
 * access tokens and the signed-in user, `/profile` the caller's own answers,
 * and `/admin` the user directory and everything else an admin can read.
 * Without a `Cache-Control` a browser may keep any of those in its disk cache,
 * where the next person at a shared computer finds them after the session is
 * over.
 *
 * A route that sets its own header still wins, because it runs later:
 * `/profile/municipalities` keeps `private, no-cache`, so an unchanged list
 * can still be answered with a 304.
 */
export const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};
