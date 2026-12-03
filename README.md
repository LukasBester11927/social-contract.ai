# Social Contract

Municipal statistics for South African municipalities: a public site with the
headline numbers, and in-depth dashboards behind a login.

An Nx monorepo containing an Angular 22 front end and a Node/Express TypeScript
API over Postgres 17.

## Layout

```
apps/
  web/        Angular 22 SPA (Material 3, SCSS, standalone components)
  web-e2e/    Playwright end-to-end tests for web
  api/        Express 5 API (Drizzle ORM, Postgres 17)
libs/
  shared/
    api-types/  Request/response contracts shared by web and api
    ui/         Presentational Angular components (StatTile, etc.)
bruno-collections/
  social-contracts/  Bruno API collection
```

Projects are tagged `scope:*` and `type:*`, and ESLint's
`@nx/enforce-module-boundaries` rule enforces who may import whom (see
`eslint.config.mjs`). Shared libs can never import from an app.

## Prerequisites

| Tool    | Version                      | Check with                            |
| ------- | ---------------------------- | ------------------------------------- |
| Node.js | >= 22.12                     | `node -v`                             |
| npm     | >= 10.9 (ships with Node 22) | `npm -v`                              |
| Docker  | >= 24, with Compose v2       | `docker -v && docker compose version` |
| Git     | any recent                   | `git -v`                              |

Docker must be running before any `db:*` or `docker:*` command. Nothing else
needs installing globally; every tool the repo uses is a dev dependency and is
run through `npx` or an npm script.

## Setup

### 1. Install dependencies

```bash
git clone <repo-url> Social-Contracts-Mono
cd Social-Contracts-Mono
npm ci
```

Use `npm ci`, not `npm install`. It installs exactly what `package-lock.json`
pins, and the lock file deliberately contains the optional dependencies for
both macOS and Linux so the same lock works locally and in Docker. Running
`npm install` on top of an existing `node_modules` can prune the other
platform's entries and break the Docker build.

`npm ci` also runs `husky` via the `prepare` script, which installs the git
hooks. Confirm with `git config core.hooksPath`, which should print `.husky/_`.

### 2. Create your .env

```bash
cp .env.example .env
```

The defaults line up with `docker-compose.dev.yml`, so the only thing you must
change is the two JWT secrets. They have to be at least 32 characters and must
differ from each other:

```bash
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(48).toString('base64url'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(48).toString('base64url'))"
```

Paste the output over the placeholder lines in `.env`. The API validates its
configuration on boot and refuses to start if anything is missing, too short or
duplicated, so a mistake here fails immediately and loudly rather than later.

`.env` is gitignored. Only `.env.example` is committed, and it is the reference
for what every variable does.

### 3. Start the containers and apply migrations

```bash
npm run db:up        # Postgres on :5432, Mailpit on :1025 and :8025, MinIO on :9000
npm run db:migrate   # creates the users and refresh_tokens tables
```

`db:up` is detached, so it returns immediately. If `db:migrate` cannot connect,
give the container a few seconds to finish its first-run initialisation and try
again, or watch it with `docker compose -f docker-compose.dev.yml logs -f`.

### 4. Run the apps

```bash
npm start            # api on :3000 and web on :4200, together
```

Open `http://localhost:4200`. The dev server proxies `/api` to the API
(`apps/web/proxy.conf.json`), so the browser only ever talks to one origin and
there is no CORS in the loop.

To run them separately, in two terminals:

```bash
npm run start:api
npm run start:web
```

### 5. Confirm the setup works

```bash
curl http://localhost:3000/api/health     # the API directly
curl http://localhost:4200/api/health     # the same, through the dev proxy
```

Both should return `"status":"ok"` with `checks.database.status` also `ok`. If
the database check reports `degraded`, the API is up but cannot reach Postgres:
check that `npm run db:up` succeeded and that `DATABASE_URL` in `.env` matches
the `POSTGRES_*` values.

Then run the checks the CI of your choice will run:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

### Ports

| Port | What                                              |
| ---- | ------------------------------------------------- |
| 4200 | Angular dev server (`npm start`)                  |
| 3000 | API (`npm start`, and the api container)          |
| 5432 | Postgres (`npm run db:up`)                        |
| 1025 | Mailpit SMTP (`npm run db:up`)                    |
| 8025 | Mailpit web interface (`npm run db:up`)           |
| 9000 | MinIO, the S3 API (`npm run db:up`)               |
| 9001 | MinIO console (`npm run db:up`)                   |
| 8080 | nginx serving the built SPA (`npm run docker:up`) |

### Mail in development

`npm run db:up` also starts [Mailpit](https://mailpit.axllent.org/), a fake
SMTP server. The API sends to it over real SMTP, so the verification flow runs
end to end without a provider account and nothing can reach a real address from
a developer's machine.

Open <http://localhost:8025> to read what was sent. Inviting somebody with
`POST /admin/invitations` puts an invitation message there within a second;
the link in it works, and accepting it is how an account gets made now that
self-service registration is off.

The switch is `SMTP_HOST`. Unset it and the API logs each message instead of
sending, which is what happens in CI. In production an unset `SMTP_HOST` makes
the API refuse to send rather than quietly drop mail. `docker compose up` has
no Mailpit in it, so set `SMTP_HOST` there to a relay you can actually reach:
`localhost` inside the api container is the container, not your machine.

### Files in development

`npm run db:up` also starts [MinIO](https://min.io/), which speaks S3. That is
the reason it is there rather than a folder on disk: uploads, presigned URLs,
path-style addressing and the credential chain all run locally exactly as they
will against AWS, so none of that meets its first real request in production.

The container starts a bucket (`social-contracts-dev`) and opens its `public/`
prefix for anonymous reads, which is what a bucket policy or a CloudFront
origin access control does in AWS. Browse it at <http://localhost:9001> with
the key and secret from `.env`.

Two kinds of object, and the difference is the key:

- `public/...` is served unsigned, through `S3_PUBLIC_BASE_URL`. Covers,
  banners, logos and og images. The URLs are durable and cacheable, which an
  og:image has to be: a crawler reads it days after a page was shared.
- `private/...` is only ever reached through a URL the API signs for one
  caller and a few minutes. Reports, invoices, and the spreadsheets an import
  was read from. `GET /api/publications/:slug/download` is the pattern:
  it checks the account and the entitlement, then hands back a link.

`S3_BUCKET` is the switch. Unset it and the API still starts and serves
everything else, but any route that touches a file fails rather than pretending
the upload went somewhere. In production leave `S3_ACCESS_KEY_ID` and
`S3_SECRET_ACCESS_KEY` unset as well: the SDK picks up the task or instance
role, which rotates itself.

The seed writes no publications and therefore no files. It used to put a
placeholder PDF per invented report into the bucket so the Download button had
something to fetch; both reading surfaces now say the library is coming soon,
and the real documents arrive through publication management. Upload one there
to exercise the bucket on a fresh clone.

### Troubleshooting

**`EADDRINUSE` on 3000 or 4200.** Something is already bound. Find it with
`lsof -ti:3000` and stop it, or change `API_PORT` in `.env` for the API.

**The Angular dev server starts on the wrong port.** Nx loads the root `.env`
into every task. Make sure you are setting `API_PORT`, not `PORT`; a bare
`PORT` moves the dev server too.

**`npm ci` fails in Docker with "Missing: ... from lock file".** The lock file
has been regenerated on one platform only. Delete `node_modules` and
`package-lock.json`, run `npm install` with no `node_modules` present so npm
resolves every platform, then commit the new lock.

**`XMinioStorageFull` on an upload.** MinIO refuses writes when the disk
under it is nearly full, and that disk is Docker's VM rather than yours. Check
it with `docker exec social-contracts-dev-minio-1 df -h /data` and reclaim
space with `docker builder prune`.

**Playwright cannot find a browser.** Run `npx playwright install` once.

**Nx hangs on a long non-interactive run.** Prefix with `NX_DAEMON=false`. The
Dockerfiles already set it.

## Everyday commands

| Command                           | What it does                                       |
| --------------------------------- | -------------------------------------------------- |
| `npm start`                       | Serve api and web together                         |
| `npm run start:api` / `start:web` | Serve one of them                                  |
| `npm test`                        | Unit tests (Vitest) across every project           |
| `npm run db:test:setup`           | Create and migrate the database the tests use      |
| `npm run e2e`                     | Playwright tests against a freshly served web      |
| `npm run lint`                    | ESLint across every project                        |
| `npm run typecheck`               | `tsc --noEmit` across every project                |
| `npm run build`                   | Production build of web and api                    |
| `npm run affected`                | lint + typecheck + test + build, only what changed |
| `npm run format`                  | Prettier write                                     |
| `npm run format:check`            | Prettier check, no writes                          |
| `npm run lint:punctuation`        | House style check (no em-dashes) across the repo   |
| `npm run graph`                   | Open the Nx project graph                          |
| `npm run api:test`                | Run the Bruno collection against a local API       |
| `npm run docker:up`               | Build and run the whole stack in Docker            |

The root `Makefile` wraps all of these plus the build and deploy steps. Run
`make help` for the full list, or `make check` before pushing to run what CI
runs.

## Deployment

Both environments run on the Monkey & River shared tier in AWS (af-south-1).

|         | Sandbox (QA and client review)                                  | Production                                                 |
| ------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Web     | https://social-contract.sbx.aws.mnrtesting.co.za                | https://www.social-contract.ai                             |
| API     | https://social-contract-api.sbx.aws.mnrtesting.co.za/api/health | https://api.social-contract.ai/api/health                  |
| Deploys | every push to `development`                                     | a manual dispatch of `deploy-production.yml` from `master` |

Both deploys run `.github/workflows/deploy.reusable.yml`: lint, typecheck and
tests, then the API image onto ECS, then the web app onto S3 and CloudFront.
`make deploy` does the same by hand. The Terraform and the deploy scripts are
in `infra/`; start at `infra/README.md`, and for the first production deploy
`infra/PRODUCTION-RUNBOOK.md`.

## Database

Drizzle ORM with generated SQL migrations. The schema lives in
`apps/api/src/db/schema/`.

```bash
npm run db:up         # start Postgres 17
npm run db:generate   # after editing the schema, emit a migration
npm run db:migrate    # apply pending migrations
npm run db:studio     # browse the data
npm run db:seed       # development fixtures, including the three seed accounts
npm run db:reset      # drop the volume and start clean
```

### The test database

The API suites exercise a real Postgres: they truncate `users`,
`auth_login_attempt` and `audit_log` between tests, and that `cascade` reaches
most of the schema, `municipality`, `publication` and `sci_score` included. So
they run against their own database and never the one the dev site is using.

```bash
npm run db:test:setup   # creates social_contracts_test and migrates it
```

Run it once after `npm run db:up`, and again after a schema change so the test
database keeps up. `apps/api/src/test-setup.ts` points the suites there and
`TEST_DATABASE_URL` is the only thing that moves them, so nothing in a local
`.env` can aim them at data somebody cares about. Without that database the
suites that need one skip rather than fail, which is deliberate: `npm test`
still passes for somebody who has only just cloned the repo.

Migrations are plain SQL under `apps/api/src/db/migrations/` and are reviewed
like any other code. Never edit one that has been applied anywhere but your own
machine; add a new one instead.

## Docker

```bash
npm run docker:up     # postgres + api + web, built from source
npm run docker:logs
npm run docker:down
```

- Web on `http://localhost:8080`, API on `http://localhost:3000`
- nginx serves the SPA and proxies `/api` to the api container, so everything
  is same-origin
- The api container applies migrations on boot. With more than one replica, set
  `RUN_MIGRATIONS=false` and run migrations as a separate release step so
  replicas do not race.

## Environment

`.env.example` documents every variable and doubles as working local defaults.
The API validates its configuration on boot (`apps/api/src/config/env.ts`) and
refuses to start if anything is missing or malformed.

The API's host and port are `API_HOST` / `API_PORT` rather than the bare
`HOST` / `PORT`: Nx loads the root `.env` into every task, and a bare `PORT`
would also be picked up by the Angular dev server.

### What is not committed

`.gitignore` keeps the following out of the repository: `.env` and every
variant except `.env.example`, private keys and certificates (`*.pem`, `*.key`,
`id_rsa*`, `certs/`, `secrets/`), build output (`dist/`, `tmp/`, `*.tsbuildinfo`),
caches (`node_modules/`, `.angular/`, `.nx/cache`), test artefacts (`coverage/`,
`playwright-report/`, `test-results/`), logs, OS and editor files, and
`docker-compose.override.yml` for local-only Compose tweaks.

If you need a new secret, add it to `.env.example` with a placeholder value and
a comment. Never commit the real one.

## Authentication

Implemented. `POST /auth/login`, `/auth/refresh`, `/auth/logout` and
`GET /auth/me` are live under `API_PREFIX`.

`POST /auth/register` is not. Self-service registration is switched off: an
account starts with an admin's invitation instead. The route is commented out
in `apps/api/src/routes/auth.route.ts` and the `/register` screen is commented
out of `apps/web/src/app/app.routes.ts`, so both answer as if they were never
there. Everything under them, `authService.register` included, is untouched.

### The admin account

Only an admin can invite an admin, so an empty database has no way in.

`ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` are that way in, everywhere. The
API creates the account on startup when the address has no account yet, as a
verified `admin`, and `npm run db:seed` creates the same one locally and
refuses to run without the pair. Both go through `ensureBootstrapAdmin` in
`apps/api/src/auth/bootstrap-admin.ts`, so there is one answer to "what is the
admin password" rather than one for a developer's machine and another for
everywhere else.

It only ever creates. An address that already has an account keeps its role
and its password: changing `ADMIN_PASSWORD` later does nothing to a live
account, because a restart that reset an admin's password would hand the
account to anyone who can read the environment.

The seed also writes two ordinary accounts, which do share the published
password in `apps/api/src/db/seed/reference.ts`. Both are plain `user` rows:
the addresses are left as they were so existing notes and bookmarks still
resolve, and the names no longer describe a role.

```
analyst@example.test  consumer@example.test
```

All three land at `/onboarding` on first sign-in. Being onboarded means having
a `user_profile` row, and nothing here invents survey answers for anybody.

- Short-lived access JWT (15m), returned in the response body and held in
  memory by Angular. Never in `localStorage`.
- Long-lived refresh token in a `HttpOnly` / `SameSite=Lax` cookie scoped to
  `/api/auth`, `Secure` in production, rotated on every refresh and stored
  only as a SHA-256 hash in `refresh_tokens`.
- Presenting an already-rotated refresh token counts as reuse: every session
  for that user is revoked and an `audit_log` row is written.
- Passwords are Argon2id (`@node-rs/argon2`) at the OWASP minimum parameters.
  A login for an unknown username still runs a hash, so response timing does
  not reveal which accounts exist.
- Failed sign-ins are counted in `auth_login_attempt`: five per identifier or
  twenty per IP in fifteen minutes returns `429` with `Retry-After`.

Roles are `user` and `admin`, strictly nested. Guard a route with
`requireAuth` and `requireRole('admin')` from
`apps/api/src/middleware/require-auth.ts`. There used to be an `analyst` in
the middle, able to file publications and work the enquiry queue without
reaching the user directory; `0011_two_user_roles` folded it into `user` and
moved its routes up to `admin`. `requireRole` still compares rank rather than
matching a role, so putting that tier back is a line in `RANK` rather than a
rewrite of every call site.

Every account is now created by invitation, which is where its role is
decided, so no request can choose its own. See `POST /admin/invitations`.

The design document and the class, activity and sequence diagrams are in
`docs`.

## Conventions

- **No em-dashes anywhere in this repo.** Not in code, comments, commit
  messages, docs or UI copy. Use a colon, a comma, a full stop or brackets. The
  same applies to en-dashes, ellipsis characters, curly quotes and non-breaking
  spaces: use the ASCII equivalents. `tools/check-ascii-punctuation.mjs`
  enforces this on every commit; run `npm run lint:punctuation` to check the
  whole repo.
- Conventional Commits, enforced by commitlint on `commit-msg`
- Prettier and ESLint run on staged files via husky + lint-staged
- A `pre-push` hook runs typecheck and tests for affected projects
- API errors always use the shared `ApiErrorBody` shape and carry an
  `x-request-id` that matches the API logs

### Git hooks

| Hook         | What runs                                                          |
| ------------ | ------------------------------------------------------------------ |
| `pre-commit` | `lint-staged`: punctuation check, Prettier, ESLint on staged files |
| `commit-msg` | `commitlint` against Conventional Commits                          |
| `pre-push`   | `nx affected` typecheck and tests                                  |

Bypass with `--no-verify` only when you have a genuine reason; the same checks
should run in CI.

### Commit message format

The `commit-msg` hook runs commitlint with
[Conventional Commits](https://www.conventionalcommits.org/). A message that
does not match is rejected and the commit does not happen.

```
type(scope): subject

optional body, after a blank line

optional footer, after a blank line
```

Only the first line is mandatory. Some real examples:

```
feat(api): add refresh token rotation
fix(web): stop the dashboard flashing on reload
docs: explain the API_PORT naming
chore(deps): bump angular to 22.1.0
refactor(shared-api-types): split the pagination types out
feat(api)!: require the refresh cookie on /auth/refresh
```

**Valid types.** Anything else is rejected.

| Type       | Use for                                              |
| ---------- | ---------------------------------------------------- |
| `feat`     | A new feature                                        |
| `fix`      | A bug fix                                            |
| `docs`     | Documentation only                                   |
| `style`    | Formatting and whitespace, no behaviour change       |
| `refactor` | A change that neither fixes a bug nor adds a feature |
| `perf`     | A change that improves performance                   |
| `test`     | Adding or correcting tests                           |
| `build`    | Build system, bundling or dependencies               |
| `ci`       | CI configuration and scripts                         |
| `chore`    | Maintenance that does not fit the above              |
| `revert`   | Reverting an earlier commit                          |

**Scopes.** Optional. If you use one, prefer the list below, which tracks the
workspace projects so `git log --grep` stays useful:

`web`, `api`, `shared-ui`, `shared-api-types`, `db`, `docker`, `deps`, `repo`

An unlisted scope produces a warning but still commits. Change `scope-enum` in
`commitlint.config.js` from `1` to `2` if you would rather it be an error, and
add new scopes there as the workspace grows.

**The rest of the rules**, all of which reject the commit:

- The type must be lower case. `Feat(api): ...` fails.
- The subject must not start with a capital. `feat(api): Add thing` fails.
- The subject must not end with a full stop.
- The subject must not be empty, and there must be a space after the colon.
  `feat(api):no space` fails, because the subject then reads as empty.
- The whole first line must be 100 characters or fewer.

Two softer rules warn but still let the commit through: a body or footer that
is not separated from the header by a blank line.

**Breaking changes.** Put a `!` before the colon, a `BREAKING CHANGE:` footer,
or both:

```
feat(api)!: require the refresh cookie on /auth/refresh

BREAKING CHANGE: clients must send the sc_rt cookie; the body form is gone.
```

Merge commits and `Revert "..."` commits generated by git are ignored by
commitlint, so they pass untouched.

To check a message without committing:

```bash
echo "feat(api): add thing" | npx commitlint
```
