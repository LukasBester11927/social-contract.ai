import type { Environment } from './environment.model';

/**
 * Swapped in for environment.ts by the `production` build configuration, which
 * is what the production pipeline builds and publishes to
 * https://www.social-contract.ai.
 *
 * Absolute for the same reason as environment.sandbox.ts: CloudFront serves the
 * SPA and the shared load balancer serves the API, on separate hostnames with
 * no proxy between them. Both are under social-contract.ai, so the
 * `sameSite: 'lax'` refresh cookie still travels between www. and api.
 *
 * The hostname is claimed in the shared-tier registry (MnR-Server-Infrastructure,
 * apps.tfvars), and infra/scripts/deploy-web.sh refuses to publish a build whose
 * URL disagrees with it. Change it there first, then here.
 */
export const environment: Environment = {
  production: true,
  apiBaseUrl: 'https://api.social-contract.ai/api',
};
