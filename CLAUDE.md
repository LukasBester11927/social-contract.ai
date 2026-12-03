# Social Contract: working notes

Nx monorepo: Angular 22 (`apps/web`) + Express 5 / TypeScript (`apps/api`) over
Postgres 17. Read `README.md` first for setup; this file covers the things that
are easy to get wrong.

## Commands

```bash
npm start              # api :3000 + web :4200
npm run affected       # lint + typecheck + test + build for changed projects
npm run db:up          # Postgres 17 in Docker
npm run db:generate    # emit a migration after a schema change
npm run db:migrate
```

Always prefer `nx affected` over running everything.

## Writing style

**Never use em-dashes.** Not in code, comments, commit messages, docs, UI copy,
log messages or anything else in this repo. Rewrite the sentence, or use a
colon, a comma, a full stop or brackets. This applies to every contributor,
human or AI.

The same goes for the other typographic characters that arrive with pasted
prose: en-dashes, ellipsis characters, curly quotes and non-breaking spaces.
They render badly in terminals, logs and diffs. Use the ASCII equivalents
(`-`, `...`, `'`, `"`, a plain space).

Enforced by `tools/check-ascii-punctuation.mjs`, which runs on staged files
through lint-staged. Check the whole repo with:

```bash
npm run lint:punctuation
```

## Comments and documentation

Comments earn their place by saying something the code cannot. If a reader can
get it from the signature, leave it out.

Every exported function, schema and router gets a doc comment. Non-obvious
private helpers get one too. The shape is always the same:

1. A one-line summary, present tense.
2. A blank line, then the rationale, but only where the code does not speak
   for itself. Explain why the code is like this, what breaks otherwise, what
   was considered and rejected.
3. The tags, last.

Tag rules:

- `@param` only when it says something the parameter name and type do not.
  `@param periodId The reporting period` is noise. `@param code Demarcation
code, already upper-cased by the schema` is not.
- `@returns` should cover what an empty array, a null or a zero means. "Empty
  when nothing has been imported yet" is the useful half.
- `@throws` wherever the function can throw, naming the error class.

Prefer a concrete failure over an abstraction. Not "converting is safer", but
"`'7.50' >= band.minScore` compares character by character and quietly gives
the wrong answer".

Two smells to watch for:

- **The same comment twice.** If you find yourself explaining the same thing
  above three copies of a helper, the helper belongs in one place. That is how
  `src/db/numeric.ts` came about.
- **Filler that restates the line below.** `// increment the counter` above
  `counter++` is worse than no comment, because it has to be maintained.

Write like a colleague explaining the tricky bit at a desk, not like generated
documentation. Vary the sentence structure, and do not open every comment with
the same stock phrase.

## Commit messages

Conventional Commits, enforced by commitlint on `commit-msg`. Full rules and
examples are in the README under "Commit message format". The short version:

```
type(scope): lower case subject with no trailing full stop
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
`ci`, `chore`, `revert`. Anything else is rejected.

Scopes (optional, unlisted ones only warn): `web`, `api`, `shared-ui`,
`shared-api-types`, `db`, `docker`, `deps`, `repo`.

First line 100 characters or fewer. Breaking changes take a `!` before the
colon and a `BREAKING CHANGE:` footer.

## Structure rules

- `libs/shared/*` must never import from `apps/*`. Enforced by
  `@nx/enforce-module-boundaries` via `scope:` / `type:` tags in each
  `project.json`. Adding a new lib means adding its tags too.
- Anything crossing the web/api boundary (request and response shapes) belongs
  in `libs/shared/api-types`, not duplicated on both sides.
- New libs: `nx g @nx/angular:library` or `nx g @nx/js:library`, then set
  `tags` and add a `typecheck` target if the generator did not.

## API

- `createApp()` in `apps/api/src/app.ts` builds the Express app without
  listening, so tests drive it through supertest. `main.ts` is only the
  listener and graceful shutdown.
- Configuration goes through the Zod schema in `src/config/env.ts`. Add new
  variables there and to `.env.example`. The process refuses to boot if
  validation fails, which is the point.
- Use `API_HOST` / `API_PORT`, not `HOST` / `PORT`. Nx loads the root `.env`
  into every task and a bare `PORT` would move the Angular dev server too.
- Throw the errors in `src/errors/http-error.ts`. The error handler converts
  them to the shared `ApiErrorBody`; anything else becomes a 500 with its
  message withheld. Express 5 forwards rejected async handlers automatically,
  so route handlers do not need try/catch.
- Log through `req.log` (pino), never `console`. ESLint enforces this in
  `apps/api`.

## Database

- Schema in `apps/api/src/db/schema/`, one file per table, re-exported from
  `index.ts`.
- After a schema change: `npm run db:generate`, review the emitted SQL, commit
  it. Never hand-edit an applied migration.
- Migrations are copied into the build output at the path that matches the
  compiled `migrate.js` (see the `assets` entry in `apps/api/project.json`); if
  you change the build layout, check `npm run db:migrate` still works in Docker.

## Web

- Standalone components, `OnPush`, signal inputs. No NgModules.
- Routes are lazy (`loadComponent`); keep it that way so the dashboard bundle
  never reaches a signed-out visitor.
- Styling uses Material 3 system tokens (`var(--mat-sys-*)`) so both themes
  work. The palette placeholders live in `apps/web/src/styles/_theme.scss`.
- `apiInterceptor` prefixes relative URLs with the API base and sets
  `withCredentials`; `authInterceptor` is registered after it, attaches the
  bearer token and retries a single 401 through `POST /auth/refresh`. The
  order is load bearing, see the docblock in `api.interceptor.ts`.
- The access token lives only in an `AuthService` signal, never in
  `localStorage`. The private area is gated on `canMatch` rather than
  `canActivate`, so the bundle is not fetched for a signed-out visitor, an
  unconfirmed address is sent to `/verify-email`, and an account that has not
  filled the profiling form in is sent to `/onboarding`, unless it is an admin
  (see "Onboarding" below). Each guard defers to
  the ones before it: only the first that wants to redirect does, which is
  what keeps them from pulling a visitor two ways at once.
- The public site and the private area are two `path: ''` parents in
  `app.routes.ts`, and their order is the mechanism rather than a style
  choice. `privateShellGuard` claims `''` first for an account that has
  finished signing up, so `/dashboard` and the legal pages render inside
  `DashboardLayout`; anything else falls through its children, the router
  backtracks, and `guestGuard` on `SiteLayout` sends the visitor to
  `/dashboard` rather than showing them the marketing site. A signed-in
  visitor therefore never sees the public pages again.
- Those two guards are exact inverses and have to stay that way.
  `privateShellGuard` is the only guard in the app that returns false rather
  than a `UrlTree`, because the routes below it are where a half-finished
  account belongs; `guestGuard` checks the whole of it rather than merely a
  session, or an unverified account would be sent to a dashboard the shell
  had just declined it, bounce back and be sent again. `app.routes.spec.ts`
  walks the real table for all three kinds of visitor.
- The auth shell is a third `path: ''`, between the two, and `/login` carries
  `signedInGuard` because neither of them covers it. The private shell has no
  `login` child and backtracks, and `guestGuard` only turns away an account
  that has finished signing up, so an unverified one was being shown a sign-in
  form for the account it was already holding a valid token for. The gate asks
  for a session and nothing more, then hands the visitor to the `returnUrl`
  they arrived with (`safeReturnUrl`, which refuses one pointing back at
  `/login`), leaving the three step guards on `/dashboard` to say where a
  half-finished account really belongs. The shell has to stay above the public
  site: below it, `guestGuard` answers `/login` first and redirects flat to
  `/dashboard`, losing the page the visitor was sent to the form from.
- Staying above the public site is also why that shell needs
  `authShellGuard`, which declines a URL with no segments left. An empty path
  matches the bare `/` whether or not a child does, so the shell claimed the
  root and rendered `AuthLayout` with an empty outlet: the showcase panel
  beside a login form with no fields, which is what an anonymous visitor got
  instead of the marketing home. The private shell has the same shape and
  settles it with a `redirectTo: 'dashboard'` first child; this one has
  nowhere to send anybody, and a redirect to `/` would match it again and
  loop. Note that asserting on `router.url` cannot catch this, because all
  three `path: ''` parents leave `/` as `/`; `app.routes.spec.ts` checks the
  title of the route that actually matched.
- The shell is an empty path, so it also needs
  `{ path: '', pathMatch: 'full', redirectTo: 'dashboard' }` as its first
  child. Without it a bare `/` matches the shell with nothing in the outlet
  and renders a sidenav beside a blank page.
- The legal pages are the one thing both layouts serve, from a shared
  `legalRoutes` array. They are also why `DashboardFooter` exists: with the
  marketing footer gone there was nowhere left inside a session to reach
  terms, privacy and cookies from. It draws on `LEGAL_LINKS` in
  `layout/nav-links.ts`, which the site footer's base row prints too,
  so a fourth legal page appears in both footers or in neither.
- Nothing else in the private area may link to a public page. The sidenav's
  Explore promo, its "Contact us" entry and the dashboard's "View map" button
  all used to, and all three became redirects straight back to the dashboard
  the moment `guestGuard` landed. The promo and the button are "coming soon"
  affordances now; "Contact us" opens `/dashboard/contact`, which renders the
  public site's `EnquiryForm` inside the shell, posts to the same
  `POST /contact-enquiries` with `sourcePage` set to `/dashboard/contact`,
  and fills in the author's name and address from the session.
- `DashboardLayout` owns the sidenav and the footer, and the routed page owns
  its own padding. Both it and `Dashboard` read one municipality through
  `CurrentMunicipalityService` rather than each calling
  `MunicipalitiesService.stats`, so the score in the sidenav and the score on
  the page cannot disagree while one request is still in flight.
- `/dashboard` is `DashboardSelect`, the picker, and `/dashboard/:code` is the
  overview. The picker shows however many municipalities there are, one
  included, so arriving at an overview is always a choice somebody made. That
  is why `CurrentMunicipalityService.code` is the `:code` segment and nothing
  else: it used to fall back to the first municipality in the list, from when
  the bare path had to be about something, and a fallback now would fetch the
  stats of a municipality nobody picked and light its sidenav entry up while
  the grid beside it was still asking which.
- An account opens the municipalities an admin has assigned it, and no
  others. See "Municipality access" below.
- The picker pages twelve at a time and has a filter row: a debounced name or
  code search and type and province selects, all in the URL and all applied
  by `GET /profile/municipalities`, which picks its fields off
  `municipalityListSchema` rather than restating them. There is no score
  filter and no score ordering, on purpose: a picker that sifts or sorts by
  band is a league table. The endpoint still accepts `band`; the picker just
  never sends it. The filters narrow
  what the caller asked to see, never what they may open: they run inside the
  assignment, not instead of it. It stays alphabetical with no sort control.
  The sidenav's "Municipal Dashboards" group still draws every municipality
  the account holds, unfiltered, which is right for a handful and will want a
  search of its own for an account holding 257.
- The dashboard's screens are children of a componentless `dashboard` route
  inside the shell, and their order is load bearing. `:code` matches a single
  segment, so it comes last or `/dashboard/publications` is fetched as a
  demarcation code called "publications". The URL is the same either way, so
  `app.routes.spec.ts` asserts on the route that matched rather than on where
  the router came to rest.
- The three `admin/*` screens add `adminGuard` on top of the shell's gate,
  which sends an ordinary user back to the dashboard rather than showing them
  a screen whose every request would 403. Below both shells sits one more
  `dashboard` route carrying the three step guards, with a `**` child: that
  wildcard is what tells an account missing a step which one it is at any
  depth, rather than handing `/dashboard/admin/users` to the not-found page.
- `verifiedGuard` and `onboardedGuard` read `emailVerifiedAt` and
  `onboardingCompletedAt` off the session payload that login, register and
  refresh already return, so neither costs a request. After writing either
  one, call `AuthService.refresh` or the guard will bounce the visitor back to
  the screen they just finished.
- `AuthService.refresh` holds a Web Lock as well as an in-tab promise. Both
  are required: refresh rotates, and two tabs presenting the same cookie look
  like token theft to the API, which answers by revoking every session the
  user has. Do not remove either guard.
- Admin actions that take something away, sign somebody out, mail somebody
  or change what the public sees ask first, through
  `ConfirmService.ask` in `features/admin/confirm-dialog`. It answers true
  only from the confirm button, puts Cancel first so a reflexive Enter does
  nothing, and names the row in `facts` so the wrong one can be noticed. Use
  it for the next such action rather than writing another confirm dialog; the
  two delete dialogs it replaced were copies of each other.
- `/explore/:slug` is the public profile every Explore and awards card links
  to, read from `GET /municipalities/by-slug/:slug/stats`, which serves the
  preview shape to everybody. The preview carries the pillars named in
  `PREVIEW_PILLAR_CODES` (financial management, administrative capacity,
  service delivery), cut on the server with their `metrics`, `judgement` and
  `keyUpdate` emptied (`toPreviewPillar`); the page lists the overall SCI
  score above them and the index's other pillars below, locked
  (`pillarTeaserRows`). Showing more means adding a code to the constant,
  never sending more and hiding it in the browser.
- `environment.ts` is swapped at build time, for `environment.production.ts`,
  `environment.sandbox.ts` or `environment.docker.ts` by the configuration of
  the same name, so the shared `Environment` interface lives in its own
  `environment.model.ts` file. Production and sandbox name their API's absolute
  URL, which `infra/scripts/deploy-web.sh` checks against the registry before
  publishing; docker is relative, because nginx proxies `/api` beside it. The
  Docker image builds `docker`, never `production`.

## Testing

- Vitest everywhere, Playwright for e2e.
- `apps/api/src/test-setup.ts` pins env vars because Vitest loads the repo
  `.env`. Do not rely on your local `.env` in a test.
- `DATABASE_URL` is one of those pins, and it is assigned rather than
  defaulted with `??=`. It used to be `??=`, which does nothing when Nx has
  already loaded the root `.env`, so the API suites ran against the
  development database and their
  `truncate table users, auth_login_attempt, audit_log cascade` emptied it.
  That cascade reaches `municipality`, `publication`, `sci_score` and most of
  the rest of the schema, so `npm test` quietly wiped the dev site. The tests
  now use `TEST_DATABASE_URL`, or `social_contracts_test` in the same
  container, which `npm run db:test:setup` creates and migrates. Run that
  again after a schema change. Never widen this back to a fallback.
- `apps/web-e2e/playwright.config.mts` must stay free of `@nx/*` imports;
  Playwright's ESM loader cannot initialise Nx's native binding.

## Metric imports

One route, `POST /admin/municipalities/:code/metrics/import`, and two file
shapes. Which one it is comes from the contents, never from a field on the
request: `readUpload` in `metric-import.service.ts` opens the file and asks
`isSciWorkbook`. The response echoes `format` back.

- `flat` is a sheet or a CSV of `metric_code,value` rows, read by
  `metric-import.parser.ts`. It writes readings and nothing else.
- `sci_workbook` is the client's municipal intelligence dashboard: a summary
  sheet and one sheet per pillar, read by `sci-workbook.parser.ts`, checked by
  `sci-workbook.validate.ts` and written by `sci-workbook.writer.ts`. It
  writes the catalogue, the readings, `sci_pillar_score`, `sci_score` and the
  municipality's profile block.

The split is parse / validate / write for a reason. The parser knows nothing
about the database, the validator is pure and takes the pillars as an
argument, and only the writer touches a transaction. That is what lets eighty
rows of rules be tested without Postgres.

Things that are easy to undo by accident:

- **Nothing is located by cell address.** The pillar weight, the metric table
  and the prose sections are all found by their label, and the table's columns
  by their heading. The prototype has already moved its table once; a reader
  pinned to B2 and row 9 does not fail, it imports a heading as a metric name.
- **The workbook is the catalogue.** It names its metrics and codes none of
  them, so the code is `<pillar_code>.<slug of the name>` and
  `metric_definition` is upserted from the file. This is why `code` is
  varchar(160): a pillar plus "Audit Committee / Municipal Public Accounts
  Committee functionality" does not fit in 80. It also makes the metric name
  load bearing, since renaming one creates a new metric and orphans the old
  one's readings.
- **`raw_value` and `raw_value_text` are one reading in two columns**, and
  `chk_metric_value_one_raw_value` keeps a row to one of them. Two of the
  eighty metrics are scored off a phrase rather than a quantity, and putting
  that phrase in `raw_value` would cost the column every average, chart and
  comparison is computed from.
- **The overall score is derived, not read.** Sum of
  `pillar score x pillar weight`, on the 0 to 10 scale `sci_score` holds, not
  the `/100` figure the summary sheet prints. Reading the printed one lets a
  headline disagree with the pillars under it.
- **`sci_score.is_published` is carried from the row a re-upload replaces.**
  A re-import must not republish a score an admin has withdrawn. Only a row
  for the same dates counts; one for merely overlapping dates is another
  report.
- **`evidence_text`, `interpretation` and `basis` are carried across too**,
  with the headline's narrative, `previous_overall_score` and `score_change`.
  None has a column in the file, and dropping them would throw away prose an
  analyst wrote on the evidence screen because somebody re-uploaded the
  scores. They used to survive by being left out of an upsert's update list;
  `loadPredecessors` in `sci-workbook.writer.ts` is what does it now.
- **`completed_at` on `dataset_import` is `sql`now()`, not `new Date()`.**
`started_at`defaults to`now()`, which is microseconds and is the
transaction's timestamp; a millisecond `Date`rounds down below it and`chk_dataset_import_completion` refuses the whole import.

Every uploaded file is backed up before anything is written:
`archiveUpload` files it under `private/imports/` and
`dataset_import.source_asset_id` names it, rejected attempts included. It is
required, not best effort. An unreachable bucket is a 503 with nothing
imported, and `createMunicipality` takes the backup before its insert so that
503 leaves no municipality behind either. A backup cannot be deleted:
`deleteAsset` refuses an asset an import points at, `/admin/media` will not
file `imports` or `invoices` as public, and in AWS the task role is denied
`DeleteObject` under `private/imports/` on a versioned bucket. That deny is
written against the key with no `S3_KEY_PREFIX`; set one and change the path
in `infra/app/main.tf` too.

`metric_definition.pillar_id` is the catalogue's own answer to which pillar a
metric belongs to, and it is what the dashboard groups by.
`scorecard_model_metric.pillar_id` still exists and is still written by the
seed: that one is per model, and the SCI workbook picks no model at all.

## Upload dates and superseded data

An upload names the first and last day it covers, `periodStart` and
`periodEnd`, picked with two date inputs (`PeriodRangeFields` in the web app).
It no longer picks a period label. `findOrCreatePeriod` in
`periods/periods.service.ts` files the dates under the `reporting_period` with
exactly those dates, creating one if there is none. A created period is
published, because nothing else publishes one.

**A period is its two dates and nothing else**, the seeded ones included.
`0019_periods_are_date_ranges` dropped `period_type`, `month_number` and
`calendar_year`, and rewrote every label to `2024-07-01 to 2025-06-30`, the
shape `periodLabel` in `periods/period-range.ts` writes. `2024/25` is gone
from the data; the seed still uses it, as `key` in `PERIODS`, to match the
progression sheets' rows to a period, and stores nothing under it. The type
was dropped because an upload's dates mostly fit none of the types, and every
reader that filtered on one quietly lost those uploads: the trend chart drew
financial years only, which is how two two-month uploads never reached it.
Anything that wants to call a period a year or a month works it out from the
dates (`isYearLong`).

`year` query parameters take the new labels, through the one `periodLabel`
schema in `validation/period-label.ts`, which is 40 characters like the
column. Seven routes used to cap `year` at 20 each, the length of `2024/25`,
and refused every date label as "Too big". The label stays a written column
rather than a generated one because Postgres refuses `date::text` in a
generated expression: its output depends on `DateStyle`.

**A newer upload replaces whatever the municipality had for overlapping
dates.** `supersedeOverlapping` in `imports/supersede.ts` runs inside the
import transaction, before the writer inserts anything. It stamps
`superseded_at` on every current row the scope holds in any period whose
dates overlap, and points the replaced `dataset_import` rows at the new one
through `superseded_by_import_id`. Nothing is deleted. Things to know:

- **Sharing a boundary day is not an overlap.** Both dates are inclusive, and
  people enter consecutive months as 1 August to 1 September, then 1
  September to 1 October. Counting the shared day made every monthly upload
  replace the one before it. Two ranges overlap when each starts strictly
  before the other ends.

- **Every read filters `superseded_at is null`**, on `metric_value`,
  `sci_pillar_score` and `sci_score`. The grain's unique indexes are partial
  on the same condition, so a seed upsert needs
  `targetWhere: isNull(... .supersededAt)`. A new read of any of the three
  tables needs the filter too, or it shows replaced data beside current data.
- **The writers insert, they do not upsert.** Even a re-upload of exactly
  the same dates retires the old rows and writes new ones, which is what
  keeps the old data on record.
- **Each format replaces what it writes.** A workbook replaces readings,
  pillar scores and the headline, but not context indicators, which come from
  another file. A flat file replaces readings only, so a corrected sheet of
  values does not take the headline with it.
- **The scope row is locked** (`lockScope`) before anything is read or
  stamped. Without it two uploads for one municipality could each retire the
  other's predecessor, and the second insert would fail on the unique index.
- **A municipality's own pages open on its own newest data.**
  `resolveMunicipalityReadPeriod` serves the stats, the metric evidence and
  the action plan. With no `year` it picks the newest published period, by
  end date, that holds current data for that scope. The register-wide
  default (`resolvePeriod`) is different on purpose: it is the period marked
  `is_current`, and only without one the latest. The newest period is
  usually a few weeks one municipality reported, and opening the leaderboard
  on it would show everybody else unscored. A municipality whose newest data
  is a short range shows it on its dashboard, but appears unscored on the
  leaderboard for the year it replaced.
- **The dashboard reports on a window of months.** The range bar at the top
  of the overview is "Showing [from] to [to]", two `MonthPicker`s: Material's
  datepicker opening on the years, then the months, and closing on a month
  (`monthSelected`), with no day view. The native date adapter is provided
  on that component, not in `app.config.ts`, so it stays in the dashboard's
  lazy chunk. Both calendars are bounded by the months the municipality has
  data in (built from `periods` on the stats response, which ignores the
  window so the bounds never shrink). Labels follow the same boundary-day
  rule as the window, so 1 September to 1 October reads `Sep 2026`
  (`endMonth` in `core/period-range.ts`). The
  choice is `CurrentMunicipalityService.selectedRange`, sent as `from` and
  `to` (`YYYY-MM`), and linked to the URL's code so another municipality
  starts over. The score, pillars and tiles report on the newest period
  inside the window; the chart draws every period inside it; a window with
  nothing in it is unscored rather than falling back to a period outside
  it. Inside means the whole period (`withinWindow`): a financial year is
  not shown for three of its months, because the score is the year's. The
  end may run one day past the window, the boundary-day rule again, so 1
  September to 1 October is September. The header, the sidebar and every
  tab read the one resource, so they all follow the window. `year` still
  names one period exactly and wins over a window.
- **The picker, the sidenav and Explore score each card by its own newest
  period.** `listAccessibleMunicipalities` and the public
  `GET /municipalities` both pass `newestPerMunicipality`, so a card shows
  the score its dashboard or profile opens on. Scored in the register's
  current period, a municipality whose uploads all name their own dates read
  "not yet scored" beside a page with a score. Ranks are null in that mode,
  since a rank compares one period; a `year` brings back the shared period
  and the ranks. `GET /provinces/stats` follows suit for its municipal
  figures (scored count, average, top municipality) when no `year` is sent,
  through the same `newestScore` join in `municipalities/score-join.ts`; the
  province's own assessment stays in the shared period. The leaderboard and
  awards keep the shared period, because comparing is what they are for.
- **The score chart is months or years, from the data.** `loadTrend` looks
  at the period the page reports on, the selected one or the newest: a
  period of a year or more makes the chart `annual` and plots only such
  periods, anything shorter makes it `monthly` and plots only the shorter
  ones. Selecting a financial year is how a municipality that has started
  uploading months gets its yearly history back on the chart. The two are never mixed, or a
  year would plot among the months inside it. `trendGranularity` carries the
  answer, the old `trend` and `trendYear` parameters are gone, and the chart
  labels each point by its months (`monthRange` in `core/period-range.ts`).
- **The chart's averages are computed, not read.** `composeTrend` in
  `municipalities/trend.ts` averages the stored headline of every published
  municipality scored in the same calendar months, once for the province and
  once for the country. The provincial and national `sci_score` rows are not
  read: only the seed writes them, for its own financial years, so every
  uploaded period drew the municipality alone. Periods are matched by month
  span (`monthSpan`), not by period id, because two municipalities rarely
  file August under the same dates. The chart runs from the municipality's
  first point to its last, and a month inside that it skipped still carries
  the averages, as a gap in its own line.
- **The response says what was replaced.** `supersededPeriods` on
  `MetricImportResponse` lists those periods, and `ImportReport` prints the
  list, so somebody who picked the wrong dates finds out in the dialog.

## Scores are arithmetic, not a column

`sci-formulas.ts` holds the SCI workbook's own expressions, quoted above each
function, and `getMunicipalityStats` runs them when it builds the response.
The pillar score is the weighted mean of its metric readings, the headline is
`SUM(D15:D22)` over the pillar contributions, and both are worked out per
request rather than read back from `sci_pillar_score.score` and
`sci_score.overall_score`. Correct a reading and the pillar above it moves with
it; without this the page shows a pillar whose own metrics do not add up to it
and nobody can say which of the two is wrong.

The stored columns are the import-time snapshot and the fallback. They are not
dead: every scope written by the two older workbook formats has pillar scores
with no metric weights underneath them, so there is nothing to average and the
column answers instead. `source` on each pillar and on the headline says which
way it went, and it describes one step rather than the whole chain: on a
pillar it is "from my metrics" against "from my column", on the headline it is
"summed from these pillars" against "from `overall_score`". A `calculated`
headline over `stored` pillars is therefore consistent, not a bug.

The chain starts one step lower, at the metric. The workbook's Score /10 is a
formula over the raw value, different on every row, and the importer never
stores what Excel cached there. `imports/score-formula.parser.ts` reads each
formula into a `ScoringRule` (a `>=`/`<=`/`=` ladder, a list of phrases, or the
`IF(OR(C<0,C>10),"",C)` pass-through) and it is written to
`metric_value.scoring_rule`. `readingScore` in
`municipalities/reading-score.ts` derives the score from the raw value and
that rule on every read, and every path that shows one municipality's metric
score goes through it. Things to know:

- **The rule is on the reading, not the definition**, for the same reason the
  weights are: a stricter ladder next year must not rescore a published year.
- **`metric_value.score` is still written**, with the score the importer
  derived, not Excel's. The provincial and national averages in
  `metrics.service.ts` are SQL `avg()`s over it, which is the leaderboard's
  trade-off again.
- **The parser refuses what it cannot read** (`UNREADABLE_SCORE_FORMULA`)
  rather than guessing, and a formula over any cell but the row's own raw
  value is refused too. Excel's cached answer is only compared, and a
  disagreement is the `SCORE_FORMULA_MISMATCH` warning.
- **Two deliberate departures from Excel.** A blank raw value is 0 to Excel, so
  `IF(C<=0,10,...)` gives an empty row a 10, and text beats every number, so
  "N/A" clears the top of a `>=` ladder. Both are null here.
- **A row with no formula takes the number typed in its Score /10 cell**, with
  no rule stored, so that score does not follow a corrected raw value until
  the formula is added. The prototype's Livability & Equity sheet is seven of
  them under "DECISION REQUIRED". Only a row whose cell is empty as well is
  stored unscored, with a `NO_SCORE_FORMULA` warning; a pillar left with
  nothing to average falls back to the sheet's pillar score, and data
  completeness falls back with it, or the page shows a score beside 0%
  assessed.
- **Flat-format and seeded readings have no rule** and keep their stored
  score, exactly as a typed workbook score does.

Four things that are easy to get wrong here:

- **Round once, at the end.** Pillar scores stay unrounded while they are
  multiplied by their weight, which is why `loadPillars` carries an
  `exactScore` that `toPillarScore` strips before the response. Round each
  contribution first and the headline lands a few hundredths off the
  spreadsheet. The published `weightedContribution` figures are rounded for
  display, so they do not add up to `valueOutOf100` exactly; that is expected.
- **Divide by the weight that was assessed.** The sheet's denominator is
  `SUMPRODUCT((K="AVAILABLE")*H)`, not `SUM(H)`, so a pillar assessed on half
  its metrics stays on the same 0 to 10 scale instead of being halved for the
  gap. `dataCompleteness` is the only thing that says how much was assessed.
- **An unassessed pillar is null, not zero.** The sheet's `IFERROR(...,0)`
  says 0, but 0 on this scale reads as `Critical` and a pillar nobody has
  looked at has not failed. `pillarScoreFrom` returns null and the caller
  falls back.
- **The pillars are loaded for an anonymous caller too.** Only those in
  `PREVIEW_PILLAR_CODES` reach a preview response, but the headline does, and
  it is summed from all of them. Leave preview on the stored column and the
  same municipality shows one score signed out and another signed in.

The band and the year-on-year change follow the score. A calculated pillar
or headline is banded by `bandFor` in `municipalities/score-bands.ts`, the
same function the importer bands with, and a calculated headline's `change`
is its own value less `previous_overall_score`. Read either off the stored
row and a corrected reading colours an Exceptional pillar Strong, or prints
the last import's movement beside a number that has since moved.
`previous_overall_score` itself is still read as stored.

Publication is untouched by any of this. `sci_score.is_published` still
decides whether there is a headline at all; the arithmetic only decides what
the number is.

The leaderboard is deliberately not on this path. `listMunicipalities`,
`ranks.ts` and the peer list read `overall_score` straight from the column,
because computing 257 municipalities in JavaScript per request is not viable
and doing it in SQL is a separate piece of work. They agree with the stats page
as long as nothing edits a reading without re-importing, which is what keeps
the import writing that column.

## Roles

Two: `user` and `admin`. `USER_ROLES` in
`libs/shared/api-types/src/lib/auth.ts` is the source of truth, and the
`user_role` Postgres enum, the Zod schemas on both sides and the dropdowns
all derive from it.

There was a third, `analyst`, between the two. It could file publications and
work the enquiry queue but not reach the user directory, the metric import or
publication delete. `0011_two_user_roles` removed it: `consumer` and
`analyst` both became `user`, and `adminRouter.use` went from
`requireRole('analyst')` to `requireRole('admin')`, so the publications and
enquiry routes are admin-only now. Nothing grants that capability back
automatically, which is the intended outcome and not an oversight: an admin
re-grants the role to whoever needs it.

Three things to know before touching this:

- `requireRole` still compares rank through the `RANK` map rather than
  matching a role, even though every call site now passes `'admin'` and it
  reads like an `isAdmin` check. Putting a middle tier back is then one line
  in `RANK` instead of a rewrite of every gate.
- The per-route `requireRole('admin')` calls in `admin.route.ts` are
  redundant with the router-level gate and are kept anyway. Each marks a
  route that is admin-only on its own merits rather than by inheritance, so
  lowering the router gate again cannot quietly open the user directory, the
  metric import and the publication delete along with the rest.
- The stored value is lower case and stays that way. `USER_ROLE_LABELS`,
  beside `USER_ROLES`, is what the four screens that show a role render:
  the directory's filter and its pill, the invite dialog and the edit dialog.
  Do not capitalise with `text-transform`, which cannot give a label that
  differs from the wire value and behaves badly on `<option>`.

The migration is worth reading before writing another enum change.
`drizzle-kit generate` emitted a version that dropped the type and cast the
column straight back, which fails on the first `'consumer'` row; the
committed one goes through `text`, maps the values, and only then puts the
new enum on.

## Auth

Implemented in `apps/api/src/auth` with the routes in
`apps/api/src/routes/auth.route.ts`. Design and diagrams live in `docs`.

There has to be an admin, and no route creates one: registration is off and
only an admin can invite an admin. `ensureBootstrapAdmin` in
`src/auth/bootstrap-admin.ts` creates `ADMIN_EMAIL` as a verified admin when
that address has no account. Both `main.ts` and the seed call it, so the admin
credentials live in `.env` and nowhere else; `reference.ts` seeds only the
two ordinary accounts, and the seed refuses to run with the pair unset.

It only ever creates. An existing account keeps its role and its password,
because a restart that reset an admin's password would hand the account to
anyone who can read the environment.

Self-service registration is switched off. Every account now starts with an
admin's invitation. Two lines do it, and they have to move together:
`authRouter.post('/register', ...)` is commented out in
`apps/api/src/routes/auth.route.ts`, and the `/register` route is commented out
of `apps/web/src/app/app.routes.ts`. Nothing under either was removed:
`authService.register`, `registerSchema`, the registration rate limit,
`AuthService.register` and the `Register` screen are all intact and still
tested, which is why `auth.route.spec.ts` and `profile.route.spec.ts` build
their users by calling the service rather than posting to the route. Restoring
one line without the other gives a form with no endpoint, or an endpoint with
no form.

Two things that are easy to get wrong and are already handled:

- `jose` is ESM only and this app builds to CJS, so it is loaded through the
  memoised dynamic import in `src/auth/jose.ts`. A static import fails with
  TS1479. Do not "tidy" it into a normal import without switching the build.
- Refresh rotation must not throw from inside `db.transaction`. A throw rolls
  back, which would undo the chain revocation and audit row that reuse
  detection just wrote. `rotateRefreshToken` returns an outcome and the caller
  throws after the commit. Keep it that way.

Drizzle wraps driver errors, so a Postgres error code sits on `.cause`, not on
the error. Use `isUniqueViolation` from `src/db/errors.ts`.

## Email verification is enforced by the API

`requireVerified` in `src/middleware/require-auth.ts` guards every private
endpoint: the `/admin` router, the `/profile` router, and the two municipality
routes with no public counterpart. It reads `req.auth.verified`, which
`requireAuth` takes from the `users` row (see "The token says who, the row
says what" below), so a redeemed link opens the gate on the very next
request.

Do not treat `requireAuth` as enough on a new private route. Registration
returns a working access token and refresh cookie before anybody has clicked
anything, so `requireAuth` alone means an address nobody has proved they own.
The web app's `verifiedGuard` is a redirect in the visitor's own browser and
stops nothing that talks to the API directly.

Three things that have to stay as they are:

- `GET /auth/me` and `POST /auth/verify-email/resend` are outside the gate.
  One is how a client learns it must verify, the other is the way out. So is
  `POST /auth/refresh`, which grants nothing private by itself.
- `optionalAuth` treats an unverified token as no token, so the routes with a
  public shape serve the public one rather than erroring.
- `signAccessToken` takes the user row, so the claim cannot be computed
  differently at different call sites. The API no longer trusts the claim,
  but the web app's copy of the user comes from the same row, and its guards
  read that, which is why it still refreshes after confirming.

Failures are `403 EMAIL_NOT_VERIFIED`, its own code so the web app can route
to the verify screen rather than show a dead end. Nothing in Angular reads it
yet; the guard covers the same ground client-side.

## The token says who, the row says what

`requireAuth` verifies the access token's signature and then reads the
caller's `users` row (`currentAccount` in `src/auth/current-account.ts`): a
suspended account is `401 ACCOUNT_DISABLED`, a missing one `401
UNAUTHENTICATED`, and `req.auth.role` and `req.auth.verified` come from the
row, not from the `role` and `ver` claims. `optionalAuth` reads it too and
treats a suspended or unverified account as anonymous.

It used to be signature-only, trusting the claims until the token expired.
Suspending somebody revoked their refresh tokens, but the access token already
in their browser kept working for up to `JWT_ACCESS_TTL`, and a demoted admin
kept the admin routes for as long. A primary-key read per request is the price
of both applying at once. Do not move it back into the token to save that
read.

`currentAccount` is its own module so the route specs that stub every service
and sign tokens for users in no database can stub it too
(`routes/admin.route.spec.ts` shows how).

The web app ends the session it is holding as soon as the API refuses it.
`authInterceptor` sends `ACCOUNT_DISABLED` straight to `AuthService.endSession`
without trying a refresh, and a refresh that fails mid-session goes there too.
`endSession` clears the session and navigates to `/login?reason=suspended` or
`?reason=expired` (with the page as `returnUrl`), which the login screen
explains. Without the navigation the visitor kept the page they were on, every
request on it failing, until they clicked something, because the guards only
run on navigation. It does nothing for a session that is already over, so a
page of refused requests navigates once, and it never fires on a cold start
with no cookie. A suspended visitor's refresh cookie is also posted to
`/auth/logout` to clear it.

## Onboarding

The profiling form at `/onboarding` runs once, between verifying an address
and reaching the dashboard. Answers go in `user_profile`, one row per user
keyed by `user_id`; the row existing is what "onboarded" means, so there is no
separate flag to drift.

Admins are exempt. The form surveys the people the dashboards are for, and
without the exemption the bootstrap admin's first visit to a new deployment
was a questionnaire. The rule is one line in `AuthService.isOnboarded`, which
counts an admin as onboarded whether or not a row exists, and it has to stay
there rather than move into `onboardedGuard`: `privateShellGuard` and
`guestGuard` read the same signal, and exempting an admin in one of them only
would have the shell decline them while the public site sent them back to it.
The API enforces nothing about onboarding, so there is nothing to change on
that side. An admin may still open `/onboarding` and fill it in. A demoted
admin with no row is sent to the form once their session picks up the new
role, which is right: they are now one of the people it is for.

The dropdown options are constants in
`libs/shared/api-types/src/lib/onboarding.ts`, which is also what
`userProfileSchema` validates against, so the list a visitor sees and the list
the API accepts cannot disagree. The column is plain text with no check
constraint on purpose: editing a list stays a code change rather than a
migration, and an option removed later survives in rows already written, which
is right for a survey answer.

## Municipality access

Which municipalities an account may open is assigned per account, in
`user_municipality_access`, and an admin writes it from the user directory:
the invite dialog carries it onto the invitation, and the edit dialog changes
it afterwards. `PATCH /admin/users/:id` takes `municipalityCodes`, the whole
set at a time, so `[]` means "take them all away" and the field being absent
means "leave them alone". That distinction is why the schema tests for the
field being present rather than for it being non-empty.

Two functions in `apps/api/src/profile/municipality-access.service.ts` are the
whole rule, and both have to stay:

- `listAccessibleMunicipalities` narrows `GET /profile/municipalities`, which
  is what the sidenav's rail and the `/dashboard` picker draw.
- `assertMunicipalityAccess` guards `/municipalities/:code/stats`,
  `/:code/metrics/:metricKey` and `/:code/action-plan`. Narrowing the list
  alone is navigation, not a gate: demarcation codes are public and sit in
  every dashboard URL, so without it an account assigned one municipality
  reads the other 256 from the address bar. A new per-municipality route
  behind a session needs this call, exactly as it needs `requireVerified`.
  `/stats` is `optionalAuth` and still serves the anonymous preview: the check
  runs only when there is a session, because the public site is a different
  surface and was never what an assignment was about.

An admin reaches every municipality by role, through
`reachesEveryMunicipality`, whatever is assigned to them. That is not a
convenience. `ensureBootstrapAdmin` creates the first admin against an empty
database and only an admin can assign anything, so an admin subject to the
gate would start with nothing and could not open the dashboards they are there
to administer. That is the exact bug that killed the previous gate, which read
`entitlement` rows only the seed ever wrote. The stored assignments are still
reported for an admin, so a promotion and a demotion do not lose them, and
`AdminUserRecord.hasEveryMunicipality` is what the screens read rather than
deriving it from the role.

Nothing about it is carried in the access token. Both functions read the
table on every request, which is why changing somebody's municipalities does
not revoke their sessions the way a demotion or a suspension does: the next
call already sees it.

`entitlement` is untouched, still gates publication downloads, and must not be
read here. It is the commerce record, with a source, an expiry, a revoked-at
that a refund writes and an order behind it. A remit does not expire on a
purchase's clock, and a refund should not take somebody's day job away.

An account with nothing assigned sees an empty picker, and the dashboard
answers 403 for any code it is sent. That is the intended state, not something
to paper over with a fallback: the fallback this replaced was the whole
register.

## Mail

`src/mail/mailer.ts` is the seam every outbound message goes through, and
there are two transports behind it. `SES_REGION` or `SMTP_HOST` is the switch,
and env.ts refuses both at once:

- `SMTP_HOST` gives an `SmtpMailer`. Locally that is the Mailpit container from
  `docker-compose.dev.yml`, showing what was sent at http://localhost:8025;
  sandbox points it at SendGrid.
- `SES_REGION` gives an `SesMailer`, which is production: Amazon SES's v2 API
  in af-south-1 with the ECS task role's credentials. Not SES's SMTP
  interface, because Cape Town does not offer one, and not another region,
  because the recipients and forwarded enquiries would leave the one the data
  lives in. The task role may send only as `MAIL_FROM_ADDRESS` (an IAM
  condition in `infra/app/domain.tf`), so changing that address is a
  Terraform change as well as an environment one.

Leave both unset and development and test get a `LoggingMailer` that writes
the message to the log, while production gets an `UnconfiguredMailer` that
throws rather than silently dropping mail somebody is waiting on. Tests swap
the whole thing with `setMailer`, and `test-setup.ts` deletes `SES_REGION` so
no suite can reach Amazon.

Both real mailers build the message with nodemailer (`TransportMailer`), so
the parts, headers and Reply-To are the same whichever one sends it.

Development sends real SMTP on purpose. A logging stand-in never exercises the
transport, the From header or the authentication, so the first time any of
that runs would otherwise be in production.

`WEB_APP_URL` builds the links. It is configuration rather than something read
off the request, because a link people are asked to click must not be built
from an attacker-supplied Host header.

## Citizen feedback

`POST /municipalities/:code/feedback`, behind `requireAuth` and
`requireVerified`, is the "Citizen feedback" tab on `/dashboard/:code`. The
service is `src/feedback/feedback.service.ts`, the tables `citizen_feedback`
and `citizen_feedback_rating` (not the `citizen_survey_*` tables, which are
the anonymous public survey and have nothing writing to them yet).

The form asks for neighbourhood, occupation, a labelled answer on a
five-point scale for each of `CITIZEN_FEEDBACK_QUESTIONS` (stored 1 to 5, 5
the best) and an optional comment. The municipality is not asked for: it is
the dashboard's own `:code`, read from `CurrentMunicipalityService` when the
form is sent and shown above it as fixed text. To write about another town,
open its dashboard. It used to be a picker over the whole register, which let
an account file feedback against a municipality it has no dashboard for.

The route enforces the same rule. `requireMunicipalityAccess` runs
`assertMunicipalityAccess` before `requireCaptcha`, so a code edited into the
path is a 403 and spends no token. The code is the path, and
`citizen_feedback.municipality_id` is the one column that ties a submission
(and through it every rating) to a place. The ratings have
no municipality column of their own, so there are never two that could
disagree. The row and its ratings are written in one transaction.

A question's `key` is what the ratings table stores. Reword a `prompt`
freely, but never change a key once answers exist against it.

The row is written first and mailed second, to `CITIZEN_FEEDBACK_EMAIL` with
`Reply-To` set to the author. `emailed_at` is stamped only once the relay
accepts it, so a null there is the list of feedback that never went. A failed
or unconfigured send is logged and the route still answers 201: the feedback
is safe, and an error would only get it submitted twice.

The limit is ten an hour per account, not per IP, counted against the table
itself. On top of that, one account may write about one municipality once
every 30 minutes (`assertNotRepeating`), so a double submit or a burst about
one town cannot drag its averages; other municipalities stay open meanwhile.
It runs after the municipality is resolved, and its 429 carries the minutes
actually left, in the message and in `Retry-After`.

The feedback tab is the only way in. The public site's "Give Citizen
Feedback" links (home, footer, Phase 2) and the placeholder dialog they
opened have been removed. Field limits are `CITIZEN_FEEDBACK_LIMITS` in
`libs/shared/api-types`, read by both the form and the schema.

## Contact enquiries

`POST /contact-enquiries` is the `/contact` page's form, open to anyone behind
the captcha and five an hour per IP. It is the citizen feedback flow again:
the `contact_enquiry` row is written first and is the record, then
`forwardEnquiry` mails it to `CONTACT_ENQUIRY_EMAIL` with `Reply-To` set to the
sender, and `emailed_at` is stamped only once the relay accepts it. A failed or
unconfigured send is logged and the route still answers 201.

Nobody else is mailed. There is no acknowledgement to the sender: the address
is unproved, so a message to it would let anybody use the form to send mail
from our domain to a stranger. The screen shows the reference instead.

`GET` and `PATCH /admin/enquiries` exist with no web screen yet.

## Captcha

The contact form, the forgot password form and the dashboard's citizen
feedback tab carry reCAPTCHA v2, the "I'm not a robot" checkbox. `requireCaptcha` in
`src/middleware/require-captcha.ts` checks `captchaToken` on the body against
Google; the route schemas never see it, since Zod strips keys it does not name.
On the feedback route it runs after `requireAuth` and `requireVerified`, so no
token is spent on a caller who would be refused anyway.

`src/captcha/captcha.ts` is the mail seam again. `RECAPTCHA_SECRET_KEY` is the
switch: set, `RecaptchaVerifier` asks siteverify; unset, development and test
accept everything and production refuses every submission rather than quietly
stop checking. Tests swap it with `setCaptchaVerifier`, and `test-setup.ts`
deletes both keys. `.env.example` carries Google's published test keys, which
render the real widget and pass every token.

v2 rather than v3 on purpose: v3 has no test keys and turns away a visitor
under a score threshold with nothing they can do about it.

The site key comes from `GET /config`, not from `environment.ts`, because a
key is tied to its registered domains and one web image serves every
environment. `CaptchaField` (`features/captcha`) is a form control whose value
is the token, and it validates itself. Two things to keep:

- **Reset the control after every failed submit.** A token is single use and
  the API's check spends it whether or not the submission then succeeds.
- **`markForCheck` after every Google callback.** The app is zoneless and the
  callbacks come from Google's iframe, so without it the form does not notice
  the tick.

## Files and object storage

`src/storage/object-store.ts` is the seam every byte goes through, and it is
the mail seam again: `S3_BUCKET` is the switch, `S3ObjectStore` talks to AWS
in production and to the MinIO container from `docker-compose.dev.yml`
locally, tests get `MemoryObjectStore`, and a deployment with no bucket gets
one that throws on every call. MinIO rather than a folder on disk for the same
reason development sends real SMTP: a folder never exercises signing, the
credential chain or path-style addressing.

`src/media/media.service.ts` owns the pairing of bytes and row. `storeAsset`
writes the object first and the `media_asset` row second, then deletes the
object if the insert fails: a row pointing at a missing key is a 404 for every
reader afterwards, while an object with no row is merely invisible.

The key decides the access model. `buildStorageKey` files everything under
`public/` or `private/`, and one bucket policy is written against that first
segment: `public/` is served unsigned through `S3_PUBLIC_BASE_URL`,
everything else only through a URL the API signs per request. That is why
`media_asset.visibility` exists rather than being inferred: an og:image needs
a durable URL a crawler can fetch days later, and a report needs one that
expires.

The uploaded filename never reaches the key, only the row and the
`Content-Disposition`. Nor does the browser's `Content-Type`: a media upload
is stored as whatever `mediaContentType` maps its extension to, because S3
hands that header back to the next reader and `text/html` served from the
public origin is a page, not a file. `.svg` is refused for the same reason.

No storage key crosses the wire. `PublicationCard` carries `canDownload` and
`coverUrl`, and the file itself comes from `GET /publications/:slug/download`,
which re-checks the account and the entitlement and answers with a signed link
as JSON. JSON and not a 302: the access token lives in a signal and is
attached by an interceptor, so a plain `<a href>` navigation would arrive with
no `Authorization` header at all.

## Password reset

Two ways in, one way out. `POST /auth/forgot-password` is the login form's
"Forgot password" link, and `POST /admin/users/:id/password-reset` is the
`lock_reset` button in the user directory. Both mail the same link to
`/reset-password?token=...`, and `POST /auth/reset-password` spends it. All
of it is in `src/auth/password-reset.service.ts`; the screens are
`features/auth/forgot-password.ts` and `reset-password.ts`.

Things to leave as they are:

- **The forgot route answers 202 before it does anything.** Every address,
  known or not, suspended or throttled, gets the same empty 202 after the
  same wait, so the form cannot be used to learn who has an account. A failed
  send is therefore only logged. Do not move the `res.status(202)` below the
  service call, and do not turn the throttle into a 429.
  `requireCaptcha` runs ahead of it, and its 400 is the one other answer; it
  is decided before the address is read, so it reveals nothing either.
- **The throttle is three per account per hour, counted off
  `password_reset_token`**, so it needs no table of its own. The admin route
  is not held to it, because a user who has spent their three is exactly who
  asks an admin.
- **The admin never sees the token and never sets a password**, for the
  reason an invitation works that way. Sending one changes nothing until the
  holder uses it, so the current password keeps working; Suspend is the
  control for stopping an account at once. A suspended account is a 409, and
  a failed send is a 500 the admin sees.
- **Redeeming spends every outstanding link for the account and revokes every
  refresh token**, in one transaction with the token row locked. It signs
  nobody in: the route is a 204 and the page sends the visitor to `/login`.
  It also stamps `email_verified_at` if it was empty, the link having proved
  the address.
- **`AuthService.resetPassword` calls `logout` afterwards.** The browser's
  refresh cookie has just been revoked, and presenting it to `/auth/refresh`
  later looks like token theft to the reuse check, which revokes every
  session again, including the one the visitor makes with the new password.
  Logout is silent for a revoked cookie and clears it. A second device still
  holding an old cookie trips the same check on its next refresh; that is
  `revokeAllForUser` behaving as it does for a suspension, not something
  this flow introduced.
- **`/reset-password` is unguarded and must stay so.** An admin's link may be
  opened in a browser that is signed in to the account, and redirecting it to
  the dashboard would leave no way to use it. `app.routes.spec.ts` covers it.

`PASSWORD_RESET_TTL` is one hour by default and covers both ways in.

## Invitations

An admin creates a user by inviting them: `POST /admin/invitations` with
`{ email, role? }` writes a `user_invitation` row and mails a link. The
invitee opens it, `GET /auth/invitations/:token` describes what they are being
invited to, and `POST /auth/invitations/:token/accept` takes their password,
creates the account and signs them in. `role` defaults to `user`, and only an
admin can reach the creating route, so an `admin` account can only ever come
from another admin.

`POST /admin/invitations` also takes `municipalityCodes`. They are written to
`user_invitation_municipality` and copied into `user_municipality_access` when
the link is accepted, so an invitee who opens it at midnight lands on a
dashboard with something in it. They hang off the invitation rather than the
address because re-inviting expires the outstanding invitation, and the
municipalities have to expire with it.

Two things the shape depends on. Only `sha256(token)` is stored, so the raw
token exists solely in the invitee's inbox and an admin never holds the
credential that sets someone else's password. And accepting stamps
`email_verified_at`: the link arrived at that address and was opened, which is
the same proof `/auth/verify-email` asks for. No `user_profile` row is
created, so the invitee lands on `/onboarding` like anybody else, unless the
invitation was for an admin, who is exempt from the form.

Re-inviting an address expires the outstanding invitation for it. Without
that, walking an invitation back from `admin` to `user` would leave a working
link to the higher role in an inbox.

User Management has two tabs, Users and Invitations (`?view=invitations`).
The second is `GET /admin/invitations` and `InvitationList`, and it lists
what has not been accepted, each `pending`, `expired` or `revoked`, with its
own search, role and status filters. Things to keep:

- **One row per address.** The list is the newest invitation for each
  address, and none for an address that has an account. Re-inviting leaves
  the earlier row behind with its expiry pulled to now, and listing it would
  offer a Resend on a role and municipality set that were deliberately
  replaced. Resend refuses such a row with a 409 for the same reason.
- **Resend rewrites the row, it does not insert one.** New token hash, a full
  `INVITATION_TTL` from now, `last_sent_at` now, revocation cleared. The new
  hash is what kills the link already in the inbox. `created_at` stays the
  first send: a resend is not a new invitation, and the tab shows both.
- **Revoked is a column, not an expiry in the past**, so the tab can tell a
  link somebody withdrew from one that ran out. `assertUsable` refuses a
  revoked row exactly as it does an expired one. Revoke applies to a pending
  invitation only; an expired one works for nobody already. Resending a
  revoked one is how it is put back.
- **Compare `created_at` in SQL.** The column is microseconds and a `Date`
  read back is milliseconds, so `gt(created_at, row.createdAt)` finds the row
  newer than itself, and resend refuses every invitation as superseded.

The web side is `/invitations/:token` in `features/auth/accept-invitation.ts`,
the path `WEB_APP_URL` builds the emailed link against. It previews the
invitation before asking for anything, shows the invited address as fixed text
rather than a field (the API reads it off the row, so an input there could not
change it), and takes an optional display name. It reads its token from the
route snapshot rather than a bound signal input: an input is not populated
until after construction, and there is nothing to do before the token is in
hand. Accepting signs the invitee in and navigates to `/dashboard`, not
straight to `/onboarding`: the link has already proved the address, and the
guards then send an ordinary invitee on to the form and leave an admin, who is
exempt from it, where they are.

## User management

`GET /admin/users`, `GET /admin/users/:id` and `PATCH /admin/users/:id`, all
admin only, in `apps/api/src/admin/users.service.ts`. The list filters on
`role`, `status` (`active` or `disabled`) and `search`, and pages like every
other list in the API. The PATCH takes
`{ role?, disabled?, municipalityCodes? }`; the last of those is "Municipality
access" above.

There is no DELETE on purpose. `users.disabled_at` is what "removed" means
here, because a deleted row takes the audit trail that references it with it.

Three things in the PATCH that are easy to undo by accident:

- An admin cannot change their own role or disable themselves. That is not
  only a foot-gun guard: it is what makes an admin-less system unreachable,
  since every change leaves its author's account intact. Do not add a
  "last admin" count in its place, which two simultaneous admins would defeat
  anyway.
- A role change and a suspension revoke every refresh token the user holds.
  `requireAuth` reads the row, so both already apply to the next request
  (a suspended one is `401 ACCOUNT_DISABLED`); revoking is what makes the
  account sign in again rather than carry on in a session that started under
  different terms. Changing the municipalities revokes nothing, and should
  not: it was never part of the session.
- An admin may assign municipalities to their own account, unlike the other
  two changes. It is neither dangerous nor irreversible, and for an admin it
  does nothing anyway. The self guard therefore tests for `role` or `disabled`
  being present rather than for the id matching.
- The row is locked for the length of the change, so two admins working on one
  account cannot both log an audit row claiming theirs was the change that
  stuck.

## Publication management

`GET /admin/publications`, `GET /admin/publications/:id`, `POST
/admin/publications`, `PATCH /admin/publications/:id` and `DELETE
/admin/publications/:id`, in
`apps/api/src/publications/admin-publications.service.ts`. Analyst or above,
except the DELETE, which is admin: everything else here is recoverable and
that is not.

Separate from the public `GET /publications`, which serves published rows to
anonymous visitors and withholds `fileKey` behind an entitlement. This one
serves drafts and archived rows and gates nothing. Keeping them apart is what
stops the paywall and the editing surface sharing a function.

Create and update are `multipart/form-data`, with the PDF in `file` and
optional cover art in `cover`. Not JSON with a separate upload step: that
leaves a publication with nothing to download whenever the second request
never arrives, which is the state `chk_publication_published` exists to make
impossible. Everything therefore arrives as a string, so the schema has
`formBoolean` and the `optionalText` / `clearableText` pair, where an empty
field means "not sent" on one and "clear this" on the other. `formBoolean`
also accepts a real boolean, because `express.json()` is mounted app-wide and
a PATCH with no file arrives as JSON quite happily; `z.coerce.boolean()` is
not usable at all, being `Boolean(value)`, and `Boolean('false')` is true.

The cover is the one thing with no empty value to send, a file part having no
such form, so `clearCover=true` removes it and a new `cover` wins over it.

Five things to leave alone:

- The DELETE guard. `entitlement.publication_id` is `ON DELETE CASCADE`, so
  deleting a document somebody holds access to would delete the record that
  they hold it, silently. An entitlement therefore makes it a 409 pointing at
  `status=archived`, and a revoked one counts: that is the history of a
  refund. `product.publication_id` is `ON DELETE RESTRICT` and is checked for
  the same reason, so the answer is a 409 rather than a 500 out of a foreign
  key. Do not relax either into a cascade.
- Two ways to remove a document, on purpose. `archived` withdraws something
  that was ever live and keeps the row; `DELETE` is for a draft uploaded by
  mistake. The audit row outlives both, because `audit_log.entity_id` is a
  plain uuid with no foreign key.
- Replacing the file writes a new `media_asset` and leaves the old one and
  its bytes in place. Somebody may have been sold the edition they
  downloaded, and the storage is cheap next to being unable to say what.
- `publicationType`, `category` and `status` are validated against
  `PUBLICATION_TYPES`, `PUBLICATION_CATEGORIES` and `PUBLICATION_STATUSES` in
  `libs/shared/api-types`. `db/schema/publication.ts` keeps copies, because
  `drizzle-kit generate` loads that file directly and cannot resolve a
  workspace path alias; `publication.spec.ts` fails if a copy drifts. Without
  it a value that passes Zod and fails the check constraint is a 500 on
  insert.
- The list orders by `created_at`, not by `published_on` the way the public
  library does. A draft has no publication date, and drafts are what this
  screen is opened for.

No route of this API serves a publication's bytes. `file.url` and
`cover.url` on the admin record, and `coverUrl` on the public card, are the
storage origin's URLs, built by `assetUrl` in `media/media.service.ts` from
`media_asset.visibility`: a private document is signed and expires, a public
cover is durable and cacheable. The admin record keeps `storageKey` too, for
support rather than for fetching, and nothing else puts one on the wire.

The one gated route is `GET /publications/:slug/download`, in
`publications.service.ts` with the rest of the public library: any account
with a confirmed address, then the same rule `listPublications` advertises
through `canDownload`, and it increments `download_count` when it signs.
Keep that rule in the one function. Two copies of it is how the badge on the
card comes to disagree with the answer at the door.

A cover is filed under `public/` and a document under `private/`, which is
what puts the paywall at the PDF and nowhere else. Cover art is how a locked
document is advertised to anonymous visitors, so a `requiresPurchase`
document still has a `coverUrl` on an anonymous card; do not move covers to
`private/` to tidy the key space up.

Nothing grants entitlements yet, so a `requiresPurchase: true` document is
today downloadable by nobody. That is the paywall working, not a bug, but it
is worth knowing before anybody marks a report paid.

## Municipality management

`GET /admin/municipalities`, `GET /admin/municipalities/:id`, `POST
/admin/municipalities`, `PATCH /admin/municipalities/:id` and `DELETE
/admin/municipalities/:id`, all admin only, in
`apps/api/src/municipalities/admin-municipalities.service.ts`. The screen is
`/dashboard/admin/municipalities`.

Separate from the public `GET /municipalities`, which serves published rows
to anonymous visitors. This one serves the unpublished ones too, which is
half of why it exists: a municipality is put together here before anybody
sees it.

`GET /admin/municipalities/:id` has no web caller, for the reason
`GET /admin/users/:id` has none: the list returns the whole record, so the
edit dialog opens on the row the table already holds.

Creating writes the `index_scope` row in the same transaction, and that is
the point of the route rather than a detail of it. Every score, reading,
insight and action plan hangs off a scope rather than off the municipality,
so a row created without one is a dashboard nothing can ever be put on. That
state is what `resolveMunicipalityPeriod` refuses with "has no municipal
index scope", and until this route existed only the seed wrote a scope.

Create is `multipart/form-data`, because an optional spreadsheet of readings
comes with it in `data` with the dates it covers in `periodStart` and
`periodEnd`, and is applied through the
same `importMetricValues` the standalone import route uses. Either shape may
be attached, a flat sheet of `metric_code` rows or an SCI workbook, and
nothing on the request says which: the importer decides from the file. A
workbook also writes a score per pillar and a weighted headline, which come
back on `import.scores`.

The answer is `{ municipality, import }`. Four things about that pairing:

- The municipality is kept whatever the spreadsheet says. A file whose rows
  are wrong comes back as `import.status: 'rejected'` with the complaints,
  because the demarcation details somebody typed are worth keeping and a
  corrected sheet is re-uploaded rather than retyped.
- What does not leave a municipality behind is a period naming nothing or a
  file that is neither shape. Both are checked before the insert, so they are
  a 400 with nothing created. `assertReadableImport` is that check, and it is
  a call to the importer's own `readUpload` and nothing else: a second
  opinion there is how a pre-flight comes to accept a file the import then
  refuses. The file is therefore opened twice, once to fail fast and once to
  apply it, which buys never answering an error to a request that
  half-succeeded.
- `periodStart` and `periodEnd` come as a pair (the schema checks that) and
  are required when a file is attached. That part is checked in the route,
  which is the only place that can see both the file and the fields.
- PATCH takes no file. Readings for a municipality that already exists go
  through `POST /admin/municipalities/:code/metrics/import`, which answers
  with a row-by-row verdict a PATCH has no room for. That route is also the
  reason this resource is addressed two ways: the CRUD routes take an `id`
  like every other admin resource, the importer takes the demarcation code it
  always has.

`demarcationCode` and `slug` are create-only, for the reason a publication's
slug is never recomputed: both are public identifiers and a link already
handed out has to keep working. The slug is derived from the name with no
random suffix, unlike a publication's, because a municipality name is unique
in practice and the slug is read by people; a collision is a 409 naming it
rather than two URLs nobody can tell apart.

Renaming carries through to `index_scope.display_name` in the same
transaction. That is what the publication filter, the admin scope picker and
the enquiry queue label a place with, so letting the two drift renames the
municipality on one screen and not on three others.

Two ways to remove one, on purpose, and they are not interchangeable.
`isPublished: false` withdraws a municipality from the public register and
every dashboard and keeps everything recorded against it. `DELETE` is for an
entry that should never have existed, and it refuses with a 409 the moment
anything references the row: `index_scope.municipality_id` cascades, so
without that guard deleting a scored municipality would take a year of
imported readings, the scores computed from them and the record of who bought
access with it, and answer 204. `dependantsOf` is the one place that decides
this; `sci_pillar_score`, `scope_insight`, `action_plan` and `metric_evidence`
are deliberately not counted, because nothing writes any of them without
readings or a score against the same scope, and that is where to add them if
the narrative screens ever gain an authoring route.

An SCI workbook publishes the headline it writes: `writeOverallScore` in
`sci-workbook.writer.ts` inserts `sci_score.is_published` true, and leaves the
flag alone on a re-import.

It used to insert a draft, on the reasoning that releasing a score is a
separate act somebody performs. The trouble was that nothing in the API
performed it: six read paths gate on `is_published`, so an imported
municipality carried a headline nothing could show. `sci_pillar_score` has no
such flag, so the pillar scores appeared regardless, and the dashboard drew
eight pillars above a blank headline. `municipality.is_published` is the real
gate on reaching the public register and defaults to false, so publishing the
score here exposes nothing that was not already the admin's to see.

The update half of that rule stands, and matters: a re-upload for the same
dates takes `is_published` from the row it replaces, so it carries the file's
numbers without overturning an admin who has withdrawn a score. There is still no route that
withdraws one; that is the control to add if publication ever has to be a
decision of its own again.

`apps/api/src/validation/` holds what reading a form body needs:
`optionalText`, `clearableText`, `formBoolean`, `clearableNumber` and
`slugify`. All of it was private to `admin-publications.schemas.ts` until
this screen wanted the same rules, and two copies is how one of them comes to
read `""` as "unchanged" while the other reads it as "clear this".
`clearableNumber` is the one that is not obvious: `z.coerce.number()` is
`Number(value)` and `Number('')` is 0, so a blank population field would
record a municipality with nobody in it.

## Johannesburg Intelligence (static page)

`apps/web/public/intelligence/johannesburg/` is a self-contained app (its own
HTML, script, stylesheet and `data/*.json`) ported from a prototype built
outside this repo. Angular copies it into the build untouched, and the
dashboard sidebar links to it with a plain `href`. It is not an Angular route,
reads no API and has its own header, so it looks nothing like the rest of the
portal. Porting it into proper components over the stats API is the real
version of this page.

Things that are easy to get wrong:

- **Script and stylesheet names carry a content hash.** `deploy-web.sh`
  caches every `.js` and `.css` for a year as immutable, which is right for
  Angular's hashed chunks and wrong for a file that keeps its name. Edit
  `app.<hash>.js` and it must be renamed, with `index.html` updated; `core`
  is imported by name from `app`, so changing it renames both.
- **The data is `.json`, which revalidates**, so a monthly update is a change
  to `data/` alone.
- **Link to `index.html`, not the folder.** The S3 origin does not resolve a
  directory to its index, and CloudFront's SPA fallback answers the miss with
  the Angular app.
- **It is not gated.** Anything in `public/` is a static file anyone can
  fetch, so the sidebar link is navigation, not access control (the same
  point as "Municipality access" above). It carries a `noindex` tag. Keep
  nothing in it that should be private.
- **Its text is ASCII escapes.** The source citations quote documents with
  en-dashes and curly quotes, so the files hold them as Unicode escape
  sequences (JS, JSON) and named entities (HTML). That passes the punctuation
  check without changing what is shown. A hand edit has to do the same.
- **The agent box answers with cited search results only.** The prototype
  asked a model through its original host, which does not exist here; it
  falls back to the search without an error. A real agent needs an API route
  and a model key.

## Not built yet

Change-password. `changePasswordSchema` and `ChangePasswordRequest` exist and
nothing calls them; section 6 of `docs/auth-api-design.md` describes the route.
Password reset is built, see "Password reset" above.

The report library has no reports, so both routes that read it are
placeholders: `/publications` and `/dashboard/publications` load
`publications-coming-soon` instead of `Publications` and
`DashboardPublications`. The two real screens are intact beside them, still
typed against the same endpoint, and restoring them is the two `loadComponent`
lines in `app.routes.ts`, which have to move together or somebody who signs in
finds the library the marketing site just told them was coming. Publication
management is untouched: it is where the first real document gets filed, and
filing one is what makes the placeholder wrong. The seed writes no
publications either, and it deletes nothing, so a database seeded before this
still holds the fourteen invented ones.

`GET /admin/users/:id` has no caller either, and that is the shape of the
screen rather than a gap: `GET /admin/users` returns the whole
`AdminUserRecord`, so the directory's edit dialog opens on the row it already
has and never fetches the user again. The route stays for Bruno and for
whatever detail view eventually wants more than a row.

The basket. `shopping_cart` and `cart_item` are in the schema and nothing
reads them: there is no cart route on either side and no checkout. The public
pages used to link "Add to cart" at `/cart`, which was never built; those
buttons now go through `accessCta` in `apps/web/src/app/core/access-cta.ts`,
which sends a signed-in client to `/dashboard` and everybody else to `/login`.
Put a new one anywhere that advertises paid data rather than inventing a
second rule for it.

Signing out is wired up in both shells. `SiteHeader.signOut` serves the public
site, from the account menu in the desktop bar and the mobile one;
`DashboardSidebar.signOut` serves the private area, from the account row at the
foot of the sidebar, which already drew an `unfold_more` chevron and now
honours it. Both call `AuthService.logout`, swallow its rejection and send the
visitor to `/` rather than to the login form.

The two are deliberately not one helper. They are four lines each, the
components have no other reason to know about each other, and what has to stay
in step is the behaviour rather than the code. If a third appears, that is the
point to reconsider.

The menu panel's width is set in `styles/_dialog.scss`, not in the shell's own
stylesheet: Material renders a menu into an overlay at the end of the body,
which a component stylesheet cannot reach. It is compounded as
`.mat-mdc-menu-panel.sc-account-menu` because Material's own panel rule sets a
min-width, weighs the same as a lone class, and is loaded later.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
