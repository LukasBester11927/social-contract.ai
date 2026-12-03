# Handover status

Source: `Social-Contracts-Mono_source_code.zip` from Monkey & River, received
3 December 2026 (encrypted; password sent separately by Rynhardt Cloete).

## What arrived

The 12 root files of the Nx monorepo:

- `README.md`, `CLAUDE.md` (developer and agent working notes)
- `package.json`, `package-lock.json`, `nx.json`, `tsconfig.base.json`
- `eslint.config.mjs`, `vitest.config.ts`, `commitlint.config.js`
- `Makefile`, `docker-compose.yml`, `docker-compose.dev.yml`

## What is missing

The archive lists these directories but they contain no files:

| Directory            | Expected contents (per README / CLAUDE.md)                        |
| -------------------- | ----------------------------------------------------------------- |
| `apps/web`           | Angular 22 SPA                                                    |
| `apps/web-e2e`       | Playwright tests                                                  |
| `apps/api`           | Express 5 API, Drizzle schema, migrations, SCI formulas, importer |
| `libs/shared`        | `api-types` and `ui` shared libraries                             |
| `infra`              | Terraform, deploy scripts, `PRODUCTION-RUNBOOK.md`                |
| `docs`               | Auth API design, class/activity/sequence diagrams                 |
| `tools`              | Test DB setup, punctuation check, ESLint rules                    |
| `assets`             | Static assets                                                     |
| `bruno-collections`  | Bruno API collection                                              |

Dotfiles are also absent: `.gitignore`, `.env.example`, `.husky/`,
`.github/workflows/` (including `deploy.reusable.yml` and
`deploy-production.yml`), and Prettier/editor config.

Without `apps/` and `libs/` the project cannot install, build or run.

## Next step

Request a complete archive from Monkey & River (ideally a `git bundle` or a
zip that includes hidden files and full history), then replace this snapshot.
