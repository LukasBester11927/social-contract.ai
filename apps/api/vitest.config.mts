import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/api',
  // Vite 8 resolves the tsconfig.base.json path aliases natively.
  resolve: { tsconfigPaths: true },
  test: {
    name: 'api',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}'],
    setupFiles: ['src/test-setup.ts'],
    reporters: ['default'],
    // One file at a time.
    //
    // Several specs here drive a real Postgres and reset it with
    // `truncate table users ... cascade` between tests. Run in parallel they
    // delete each other's fixtures, which shows up as a handful of unrelated
    // assertions failing differently on every run. Isolating per file would
    // mean a schema or a database each, which is a lot of machinery for a
    // suite that finishes in about four seconds serially.
    fileParallelism: false,
    coverage: {
      reportsDirectory: '../../coverage/apps/api',
      provider: 'v8' as const,
      exclude: ['src/db/migrations/**', 'src/main.ts', '**/*.spec.ts'],
    },
  },
}));
