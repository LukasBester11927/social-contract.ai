import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';
import { TooManyRequestsError } from '../errors/http-error';
import { isLivenessProbePath } from './health-path';

/**
 * A per-IP ceiling on every request the API serves.
 *
 * This is the blunt instrument. The targeted limiters are the ones that
 * matter for abuse: `assertNotLocked` throttles credential stuffing per
 * email address, `assertRegistrationAllowed` guards the Argon2 hash, and
 * `assertNotFlooding` covers the contact form. None of them help against a
 * single address pulling `/municipalities/geo` in a loop, because that
 * endpoint is only expensive, not sensitive. This does.
 *
 * Counted in memory rather than in Postgres, which is the opposite of the
 * choice made in `auth/login-attempts.ts` and deliberately so. That limiter
 * runs on a handful of endpoints and needs the attempt rows anyway; this one
 * runs on every request, and a write per request to keep the count exact
 * across containers would be a heavier load than the flood it absorbs. The
 * cost is that N instances give an effective ceiling of N times the limit.
 * For a coarse backstop that is fine, and the limits that must be exact are
 * still in the database.
 *
 * @returns Middleware, or a pass-through when `RATE_LIMIT_MAX` is 0.
 */
export function createRateLimiter(): RequestHandler {
  const config = env();
  const windowMs = config.RATE_LIMIT_WINDOW_MINUTES * 60_000;

  // express-rate-limit reads a limit of 0 as "refuse everything", which is
  // never what somebody setting it meant. Treat it as the off switch.
  if (config.RATE_LIMIT_MAX === 0) {
    return (_req, _res, next) => next();
  }

  return rateLimit({
    windowMs,
    limit: config.RATE_LIMIT_MAX,
    // `RateLimit-*` per the IETF draft. The older `X-RateLimit-*` headers are
    // off: nothing in this repo reads them, and sending both doubles the
    // bytes on every response for no gain.
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // The Docker healthcheck polls every 30s from one address, and behind a
    // load balancer every probe arrives from the same IP. Counting them would
    // spend the budget on traffic that costs nothing to serve, and the
    // failure mode is the balancer being told the API is down while it is
    // merely busy. Only the liveness route, though: `/health` pings the
    // database, and is counted like any other request that costs a query.
    skip: (req) => isLivenessProbePath(req.path),
    // Hand off to the error handler instead of writing the response here, so
    // a refusal carries the same ApiErrorBody, request id and Retry-After as
    // every other 429 the API returns.
    handler: (_req, _res, next) => {
      next(
        new TooManyRequestsError(
          'Too many requests. Please slow down and try again shortly.',
          Math.ceil(windowMs / 1000),
        ),
      );
    },
  });
}
