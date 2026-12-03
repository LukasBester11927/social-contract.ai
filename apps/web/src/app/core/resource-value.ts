import type { Resource } from '@angular/core';

/**
 * A resource's value, or `fallback` while the resource is in an error state.
 *
 * `defaultValue` covers a resource that has not answered yet, and nothing
 * else: once a request fails, `value()` throws `ResourceValueError` rather
 * than handing back the default. Every `computed` that read it threw with
 * it, so one failed `GET /lookups` (a 500 from the dev proxy while the API
 * restarted was enough) took down every screen that draws a filter menu,
 * the private home page first. Reading through this keeps those screens on
 * their empty state, which each one already draws, and leaves the failure
 * to whatever reads `status()` or `error()` to report it.
 *
 * @param fallback The same empty response the resource's `defaultValue` is,
 *   so a failed load looks like a load that found nothing.
 */
export function settledValue<T>(resource: Resource<T>, fallback: T): T {
  return resource.status() === 'error' ? fallback : resource.value();
}
