import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    rules: {
      // The API logs through pino, never through console.
      'no-console': 'error',
    },
  },
  {
    files: ['**/*.spec.ts', 'drizzle.config.ts', 'vitest.config.mts'],
    rules: {
      'no-console': 'off',
    },
  },
];
