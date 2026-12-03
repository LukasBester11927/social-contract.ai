import type { Environment } from './environment.model';

/**
 * Swapped in for environment.ts by the `sandbox` build configuration, which is
 * what the sandbox pipeline builds (see apps/web/project.json).
 *
 * Absolute, unlike the other two. On AWS the SPA is served from CloudFront and
 * the API from the shared load balancer, on separate hostnames, with no proxy
 * in between to keep `/api` same-origin. Both are under mnrtesting.co.za, so
 * the requests are cross-origin but same-site, which is what lets the
 * `sameSite: 'lax'` refresh cookie travel.
 *
 * The hostname is claimed in the shared-tier registry
 * (MnR-Server-Infrastructure, apps.tfvars), and infra/scripts/deploy-web.sh
 * refuses to publish a build whose URL disagrees with it. Change it there
 * first, then here.
 */
export const environment: Environment = {
  production: true,
  apiBaseUrl: 'https://social-contract-api.sbx.aws.mnrtesting.co.za/api',
};
