import type { Environment } from './environment.model';

/**
 * Swapped in for environment.ts by the `docker` build configuration, which is
 * what apps/web/Dockerfile builds for the docker compose stack.
 *
 * Relative, because nginx serves the bundle and proxies `/api` on the same
 * origin. This was the `production` configuration until production moved to
 * AWS, where the API has a hostname of its own and the bundle has to name it.
 */
export const environment: Environment = {
  production: true,
  apiBaseUrl: '/api',
};
