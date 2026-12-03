import { env } from '../config/env';

/**
 * The path a probe is compared on: the query string dropped, and a trailing
 * slash too, since Express routes `/health/live/` to the same handler.
 */
function probePath(url: string): string {
  const path = url.split('?', 1)[0];

  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** `API_PREFIX` without a trailing slash, so `/api/` and `/api` agree. */
function prefix(): string {
  return env().API_PREFIX.replace(/\/+$/, '');
}

/**
 * Whether a request is the liveness probe, `/health/live` under the API
 * prefix, and nothing else.
 *
 * This is the only route the global rate limiter leaves alone. The load
 * balancer and the container check poll it every few seconds, each from one
 * address, and it touches nothing, so counting it would spend that address's
 * budget and have the task reported down while it is merely busy.
 *
 * An exact match, not a suffix. The test used to be "ends in `/health`", which
 * also exempted `/api/content/pages/health` and every other route whose last
 * segment the caller chooses, so a database query could be had with no rate
 * limit and no log line at all.
 *
 * @param url A path or a full request URL; a query string and a trailing slash
 *   are ignored.
 */
export function isLivenessProbePath(url: string | undefined): boolean {
  return url !== undefined && probePath(url) === `${prefix()}/health/live`;
}

/**
 * Whether a request is one of the two health routes, `/health` or
 * `/health/live`, under the API prefix.
 *
 * The request logger leaves both alone: the balancer and uptime monitors poll
 * them every few seconds, which drowns real traffic and, on AWS, is billed by
 * the gigabyte. Only the liveness route also escapes the rate limiter, see
 * {@link isLivenessProbePath}. `/health` takes a pool connection for its ping,
 * and leaving it uncounted made it the cheapest way to starve the pool.
 *
 * @param url A path or a full request URL; a query string and a trailing slash
 *   are ignored.
 */
export function isHealthCheckPath(url: string | undefined): boolean {
  if (url === undefined) {
    return false;
  }

  const path = probePath(url);

  return path === `${prefix()}/health` || path === `${prefix()}/health/live`;
}
