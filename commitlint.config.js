/** @type {import('@commitlint/types').UserConfig} */
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // Keep scopes aligned with the workspace projects so `git log --grep` works.
    'scope-enum': [
      1,
      'always',
      ['web', 'api', 'shared-ui', 'shared-api-types', 'db', 'docker', 'deps', 'repo'],
    ],
    'body-max-line-length': [0],
  },
};
