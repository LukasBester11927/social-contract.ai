import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/shared/api-types',
  // Vite 8 resolves the tsconfig.base.json path aliases natively.
  resolve: { tsconfigPaths: true },
  test: {
    name: 'shared-api-types',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/libs/shared/api-types',
      provider: 'v8' as const,
      exclude: ['**/*.spec.ts'],
    },
  },
}));
