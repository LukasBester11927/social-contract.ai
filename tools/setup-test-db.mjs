/**
 * Create the database the API test suites run against, and migrate it.
 *
 * The suites truncate `users` and friends between tests, so they must never
 * point at the database the dev site is using. `apps/api/src/test-setup.ts`
 * sends them to `TEST_DATABASE_URL`, or to a `social_contracts_test` database
 * in the `docker-compose.dev.yml` Postgres when that is unset; this script is
 * what puts that database there.
 *
 * Idempotent, so it is safe to run whenever the schema has moved on: an
 * existing database is left alone and only the pending migrations are applied.
 *
 *   npm run db:test:setup
 */
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const DEFAULT_URL =
  'postgresql://social_contracts:social_contracts@localhost:5432/social_contracts_test';

const url = new URL(process.env.TEST_DATABASE_URL ?? DEFAULT_URL);

// The name is decoded because `URL` keeps the pathname percent-encoded, and it
// is quoted below rather than interpolated bare: `create database` takes no
// parameters, so the identifier has to be escaped by hand.
const name = decodeURIComponent(url.pathname.replace(/^\//, ''));

if (!name) {
  throw new Error(`No database name in ${url.origin}${url.pathname}`);
}

/**
 * Connect to `postgres` rather than the target, which may not exist yet.
 * Every server has it, and `create database` cannot run from inside the
 * database it is creating.
 */
const maintenance = new URL(url);
maintenance.pathname = '/postgres';

const client = new pg.Client({ connectionString: maintenance.href });

await client.connect();

try {
  await client.query(`create database "${name.replace(/"/g, '""')}"`);
  console.log(`Created ${name}`);
} catch (error) {
  // 42P04 is duplicate_database. Anything else is a real problem: a bad
  // password or a server that is not listening should stop here rather than
  // fall through to a migration that fails with a less obvious message.
  if (error.code !== '42P04') {
    throw error;
  }

  console.log(`${name} is already there`);
} finally {
  await client.end();
}

// Through the ordinary migrator, so the test database is built exactly the way
// every other one is. `DATABASE_URL` is what `env.ts` reads; it is set only
// for this child, so nothing here can touch the development database.
//
// `.env` is loaded for the rest of the configuration the migrator's logger
// pulls in, JWT secrets included. An entry already in the environment beats
// the file, which is what keeps the `DATABASE_URL` below from being replaced
// by the development one sitting in `.env`.
execFileSync(
  'npx',
  ['tsx', '--env-file-if-exists=.env', 'apps/api/src/db/migrate.ts'],
  {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url.href },
  },
);
