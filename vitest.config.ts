import { defineConfig } from 'vitest/config';

/**
 * Root config so `npx vitest` and the Vitest IDE extensions can run every
 * project at once. `npm test` goes through Nx instead, which runs each
 * project's own config and caches the result.
 *
 * The globs are explicit: a `**` pattern also matches build output under
 * `dist/`, which collects each spec a second time without its setup files.
 */
export default defineConfig({
  test: {
    projects: [
      'apps/*/vite.config.mts',
      'apps/*/vitest.config.mts',
      'libs/*/*/vite.config.mts',
      'libs/*/*/vitest.config.mts',
    ],
  },
});
