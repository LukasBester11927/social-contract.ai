/**
 * Lives in its own file because every other build swaps environment.ts for
 * another file: if the interface lived in environment.ts, the replacement would
 * end up importing itself.
 */
export interface Environment {
  production: boolean;
  /**
   * Base URL every API call is prefixed with. Relative in the development and
   * docker builds: the dev server proxies `/api` (proxy.conf.json) and nginx
   * proxies it in Docker, so requests stay same-origin.
   *
   * Absolute in the sandbox and production builds, where CloudFront serves the
   * SPA and the API has a hostname of its own. See environment.sandbox.ts for
   * why the refresh cookie still travels.
   */
  apiBaseUrl: string;
}
