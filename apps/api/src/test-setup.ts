/**
 * Vitest loads the repo's .env, so a developer's local settings would
 * otherwise change how tests behave. Pin the values tests depend on, and only
 * fall back for the ones they do not care about.
 */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';

/**
 * Assigned, never `??=`. Nx loads the root `.env` into every task, so
 * `DATABASE_URL` is already set by the time this runs and a `??=` left it
 * alone: the suites ran against the development database and their
 * `truncate table users, auth_login_attempt, audit_log cascade` emptied it.
 * `npm test` silently signed the developer out of their own dev site and took
 * the seeded accounts with it.
 *
 * `TEST_DATABASE_URL` is the only way to move it, so pointing the tests
 * somewhere has to be deliberate. The default is the second database in the
 * `docker-compose.dev.yml` Postgres, created by `npm run db:test:setup`.
 */
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://social_contracts:social_contracts@localhost:5432/social_contracts_test';

process.env.JWT_ACCESS_SECRET = 'test-access-secret-that-is-long-enough';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-that-is-long-enough';

// The global limiter counts every supertest request from the same loopback
// address, so a shared app across a long spec file would eventually trip it
// and fail tests that have nothing to do with rate limiting. Lifted well
// clear here; `rate-limit.spec.ts` sets its own low value.
process.env.RATE_LIMIT_MAX = '100000';
process.env.RATE_LIMIT_WINDOW_MINUTES = '15';

/**
 * No bucket, so `objectStore()` answers with `MemoryObjectStore` and nothing
 * a test uploads leaves the process.
 *
 * Deleted rather than left alone, for the same reason `DATABASE_URL` is
 * assigned rather than defaulted: the root `.env` points `S3_BUCKET` at the
 * development MinIO, Nx loads that file into every task, and a suite writing
 * real publication PDFs into the development bucket is the object-storage
 * version of the bug that emptied the dev database. A test that wants a store
 * swaps one in with `setObjectStore`.
 */
delete process.env.S3_BUCKET;

// Pinned so the feedback route always has somewhere to forward to, whatever
// the developer has in .env. The spec that wants it unset deletes it.
process.env.CITIZEN_FEEDBACK_EMAIL = 'feedback@example.test';
process.env.CONTACT_ENQUIRY_EMAIL = 'enquiries@example.test';

// No captcha keys, so `captcha()` answers with `AcceptingVerifier` and no
// suite calls Google. Deleted for the reason `S3_BUCKET` is: the root `.env`
// carries Google's test keys. A spec that wants a verdict uses
// `setCaptchaVerifier`.
delete process.env.RECAPTCHA_SITE_KEY;
delete process.env.RECAPTCHA_SECRET_KEY;

// No SES, so a suite that sends mail reaches the logging mailer, or an SMTP
// relay if the developer's .env names one, never Amazon. Production sets
// SES_REGION, and a local .env copied from a deployed task definition would
// otherwise send every test's mail to real addresses. A spec that wants
// SesMailer constructs it with a stand-in client.
delete process.env.SES_REGION;
delete process.env.SES_CONFIGURATION_SET;
