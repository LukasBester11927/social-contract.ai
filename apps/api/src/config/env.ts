import { z } from 'zod';

/**
 * Reads an empty string as an absent variable.
 *
 * Docker Compose writes `S3_ENDPOINT: ${S3_ENDPOINT:-}` as an empty string
 * rather than leaving the name out, so a deployment that has deliberately not
 * set an optional variable still arrives with one. Without this, "unset"
 * fails validation: an empty string is not a URL, and `Number('')` is zero,
 * which is not a positive integer.
 */
const blank = (value: unknown): unknown => (value === '' ? undefined : value);

/**
 * The process refuses to start unless every variable below is present and
 * valid, so nothing downstream has to defend against missing configuration.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // Prefixed rather than the bare HOST/PORT: Nx loads the root .env into every
  // task, and a bare PORT would also be picked up by the Angular dev server.
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().positive().default(3000),

  /** Path the API is mounted under, e.g. `/api` -> `GET /api/health`. */
  API_PREFIX: z.string().startsWith('/').default('/api'),

  /**
   * How long an idle keep-alive connection stays open, in milliseconds.
   *
   * Has to be longer than the idle timeout of the load balancer in front, 60
   * seconds by default on an ALB, so that the balancer is always the side that
   * closes. The other way round, Node closes a socket at the moment the ALB
   * reuses it, and the request on it comes back as a 502. Node's own default
   * is 5 seconds. Raise this if the balancer's idle timeout is ever raised.
   */
  HTTP_KEEP_ALIVE_TIMEOUT_MS: z.preprocess(
    blank,
    z.coerce.number().int().positive().default(65_000),
  ),

  /**
   * How many reverse proxies sit in front of the API, or which addresses to
   * believe. `0` trusts nothing.
   *
   * Everything this enables is read out of `X-Forwarded-For`, a header the
   * client writes, so the safe direction is downwards. Trust one hop more
   * than the traffic actually crosses and a caller chooses its own `req.ip`:
   * that is the key the rate limiter counts against and the address written
   * to `audit_log` and `auth_login_attempt`, so the limiter becomes a
   * formality and the audit trail records whatever it was told.
   *
   * Set it to the number of proxies in front of the process, usually `1` for
   * a single load balancer, or to a comma-separated list of proxy addresses,
   * subnets or the Express presets (`loopback`, `linklocal`, `uniquelocal`).
   * `true` is refused: it trusts the whole chain, which is the same as
   * letting the client pick.
   */
  TRUST_PROXY: z
    .string()
    .default('0')
    .refine(
      (value) => value !== 'true',
      'Use a hop count or a list of addresses, not true, which trusts the whole X-Forwarded-For chain',
    )
    .transform((value) => (/^\d+$/.test(value) ? Number(value) : value)),

  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  /**
   * How long a request waits for a pool connection before giving up, in
   * milliseconds. `0` waits forever.
   *
   * Forever is pg's default and the reason this exists. With every connection
   * busy, requests used to queue without limit, each holding its socket and
   * its memory, until the task ran out and was killed: a slow database turned
   * into an outage. Failing after a few seconds sheds the excess instead.
   */
  DATABASE_CONNECTION_TIMEOUT_MS: z.preprocess(
    blank,
    z.coerce.number().int().nonnegative().default(5000),
  ),

  /**
   * The longest a single SQL statement may run, in milliseconds, on every
   * connection the pool opens. `0` leaves it to the server, which has none.
   *
   * The API's queries take milliseconds, so one that runs for half a minute is
   * stuck, and with no ceiling it keeps one of a handful of connections until
   * it finishes. The migrator turns it off (`apps/api/docker-entrypoint.sh`):
   * building an index on a big table is allowed to take a while.
   */
  DATABASE_STATEMENT_TIMEOUT_MS: z.preprocess(
    blank,
    z.coerce.number().int().nonnegative().default(30_000),
  ),

  /**
   * How long a transaction may sit open with nothing running before the server
   * ends the session, in milliseconds. `0` leaves it to the server.
   *
   * An open transaction holds its connection and its row locks, so one left
   * idle by a bug or an await that never returns blocks everything queued
   * behind those rows. No transaction here waits anywhere near a minute
   * between statements.
   */
  DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: z.preprocess(
    blank,
    z.coerce.number().int().nonnegative().default(60_000),
  ),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Verify the database server's certificate. The same rule as
   * `SMTP_REJECT_UNAUTHORIZED`: turning it off leaves the connection
   * encrypted but unauthenticated, so anything that can sit in the path can
   * present its own certificate and read every row that crosses it.
   *
   * Only set false for a local Postgres with a self-signed certificate.
   * Managed providers that issue their own CA want that CA trusted by the
   * host instead.
   */
  DATABASE_SSL_REJECT_UNAUTHORIZED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Comma-separated list of origins allowed to send credentialed requests.
   * The refresh-token cookie only travels cross-origin when the origin matches.
   */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:4200')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  /** Signing secret for access tokens. Rotate per environment. */
  JWT_ACCESS_SECRET: z.string().min(32),
  /** Signing secret for refresh tokens. Must differ from the access secret. */
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  JWT_ISSUER: z.string().default('social-contracts-api'),
  JWT_AUDIENCE: z.string().default('social-contracts-web'),

  /** Name of the httpOnly cookie carrying the refresh token. */
  REFRESH_COOKIE_NAME: z.string().default('sc_rt'),
  /** Set to the parent domain when API and web are on different subdomains. */
  REFRESH_COOKIE_DOMAIN: z.string().optional(),

  /**
   * Origin of the Angular app, used to build the links that go out by email.
   * The API cannot infer it: a verification mail is sent from a background
   * path with no request to read a Host header from, and trusting that header
   * for a link we then ask someone to click is how host-header poisoning
   * turns into a stolen token.
   */
  WEB_APP_URL: z.url().default('http://localhost:4200'),

  /** How long a verification link stays good. */
  EMAIL_VERIFICATION_TTL: z.string().default('24h'),

  /**
   * How long an invitation link stays good. Far longer than a verification
   * link because the two are opened under different circumstances: one lands
   * seconds after somebody chose to register, the other arrives unannounced
   * and may sit until the person is next at their desk.
   */
  INVITATION_TTL: z.string().default('7d'),

  /**
   * How long a password reset link stays good. Short, because the link is a
   * password in all but name: whoever holds it can take the account, and it
   * travels through a mail system nobody here controls. Somebody who asked
   * for one is waiting for it, so an hour is plenty.
   */
  PASSWORD_RESET_TTL: z.string().default('1h'),

  /**
   * SMTP relay, one of the two ways mail leaves. `SMTP_HOST` is the switch:
   * set it and the API sends through SMTP, leave it unset (and `SES_REGION`
   * too) and development logs the message instead while production refuses
   * to pretend it sent anything. See `src/mail/mailer.ts`.
   *
   * Locally this points at the Mailpit container in `docker-compose.dev.yml`,
   * which accepts any credentials and shows what arrived at
   * http://localhost:8025. The sandbox deployment points it at SendGrid.
   */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /**
   * True for implicit TLS on connect, which is port 465. Port 587 wants this
   * false and upgrades through STARTTLS afterwards, so the common production
   * setup is `SMTP_PORT=587` with `SMTP_SECURE=false`, which reads like a
   * mistake and is not.
   */
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Reject a relay whose certificate does not verify. Only ever set false for
   * a local relay with a self-signed certificate; doing it against a real one
   * throws away the point of TLS.
   */
  SMTP_REJECT_UNAUTHORIZED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Amazon SES over its API, the other way mail leaves. `SES_REGION` is the
   * switch, and it cannot be set alongside `SMTP_HOST`.
   *
   * The API rather than SES's SMTP interface because af-south-1, where the
   * data has to stay, has no SMTP endpoint. It also needs no credential of
   * its own: the SDK takes the ECS task role, whose policy names the one From
   * address it may send as.
   */
  SES_REGION: z.preprocess(blank, z.string().min(1).optional()),
  /**
   * The configuration set every message is sent through, for its suppression
   * list and reputation metrics. Optional, and meaningless without
   * `SES_REGION`. The task role has to be allowed this set as well as the
   * identity, or every send is refused.
   */
  SES_CONFIGURATION_SET: z.preprocess(blank, z.string().min(1).optional()),

  /** The From address on everything the API sends. */
  MAIL_FROM_ADDRESS: z.email().default('no-reply@social-contract.ai'),
  MAIL_FROM_NAME: z.string().default('Social Contract'),

  /**
   * Where contact form enquiries are forwarded, for the reason and on the
   * terms `CITIZEN_FEEDBACK_EMAIL` below is: stored in `contact_enquiry`
   * first, mailed here second with `Reply-To` set to the sender. Unset, the
   * enquiry is still kept and each one logs a warning with `emailed_at` null.
   */
  CONTACT_ENQUIRY_EMAIL: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .pipe(z.email('CONTACT_ENQUIRY_EMAIL must be an email address').max(254))
      .optional(),
  ),

  /**
   * Where citizen feedback is forwarded. Each submission is stored in
   * `citizen_feedback` first and mailed here second, with `Reply-To` set to
   * the author so the inbox can answer them directly.
   *
   * Optional, because the row is the record and the mail is a notification
   * of it. Unset, feedback is still accepted and kept, and every submission
   * logs a warning with `emailed_at` left null, so nothing is lost and the
   * gap is visible rather than silent.
   */
  CITIZEN_FEEDBACK_EMAIL: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .pipe(z.email('CITIZEN_FEEDBACK_EMAIL must be an email address').max(254))
      .optional(),
  ),

  /**
   * Google reCAPTCHA v2, the "I'm not a robot" checkbox on the contact form
   * and the citizen feedback form. `RECAPTCHA_SECRET_KEY` is the switch, and
   * the two are set together or not at all. See `src/captcha/captcha.ts`.
   *
   * The site key is public and the web app fetches it from `GET /config`
   * rather than having it compiled in: a key is tied to the domains it was
   * registered for, and one web image serves every environment.
   *
   * Locally these are Google's published test keys, which render the real
   * widget with a "for testing purposes only" banner and pass every token, so
   * development exercises the script, the callback and the server-side check.
   */
  RECAPTCHA_SITE_KEY: z.preprocess(blank, z.string().min(1).optional()),
  RECAPTCHA_SECRET_KEY: z.preprocess(blank, z.string().min(1).optional()),

  /**
   * Object storage. `S3_BUCKET` is the switch: set it and uploads, covers and
   * report files live in S3, leave it unset and `objectStore()` decides what
   * that means for the environment. See `src/storage/object-store.ts`.
   *
   * The same client talks to AWS and to the MinIO container in
   * `docker-compose.dev.yml`. MinIO is the only reason `S3_ENDPOINT` exists:
   * on AWS it stays unset and the SDK resolves the regional endpoint itself.
   */
  S3_BUCKET: z.preprocess(blank, z.string().min(3).max(63).optional()),
  /**
   * Required by the SDK even when it means nothing, which is the case for
   * MinIO. On AWS this must be the bucket's own region or every request pays
   * for a redirect.
   */
  S3_REGION: z.preprocess(blank, z.string().default('us-east-1')),
  /** Set for MinIO, or for any S3-compatible service. Unset on AWS. */
  S3_ENDPOINT: z.preprocess(blank, z.url().optional()),
  /**
   * Put the bucket in the path (`http://host:9000/bucket/key`) rather than in
   * the hostname. MinIO only serves path style unless it has been given DNS
   * for every bucket, so this defaults to on whenever `S3_ENDPOINT` is set and
   * off against AWS, which has deprecated it. Set it explicitly to override.
   */
  S3_FORCE_PATH_STYLE: z.preprocess(
    blank,
    z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
  ),
  /**
   * Static credentials, for MinIO and for anywhere outside AWS. Leave both
   * unset in production: a task or instance role is picked up by the SDK's
   * default provider chain, and a role that rotates itself beats a secret
   * sitting in an environment variable.
   */
  S3_ACCESS_KEY_ID: z.preprocess(blank, z.string().optional()),
  S3_SECRET_ACCESS_KEY: z.preprocess(blank, z.string().optional()),
  /**
   * Where public objects are served from: a CloudFront distribution, or the
   * MinIO container locally. Everything under the `public/` prefix is reached
   * through this, unsigned.
   *
   * It has to be a durable URL rather than a signed one. An og:image is read
   * by a crawler days after the page was shared, and a cover behind a URL that
   * expires in fifteen minutes cannot be cached by anything. Leave it unset
   * and public objects fall back to signed URLs, which works but gives up
   * both of those.
   */
  S3_PUBLIC_BASE_URL: z.preprocess(blank, z.url().optional()),
  /**
   * How long a signed download link stays good, in seconds.
   *
   * Short on purpose. The link is the whole credential: anyone holding it can
   * fetch the object, so it wants to outlive a slow download and not much
   * else.
   */
  S3_SIGNED_URL_TTL: z.preprocess(
    blank,
    z.coerce.number().int().positive().max(604800).default(900),
  ),
  /**
   * Prefixed in front of every key, so one bucket can hold more than one
   * environment. Empty by default. A trailing slash is added if it is missing,
   * because `staging` and `staging/` must not produce two key spaces.
   */
  S3_KEY_PREFIX: z.preprocess(
    blank,
    z
      .string()
      .default('')
      .transform((value) => {
        const trimmed = value.replace(/^\/+|\/+$/g, '');
        return trimmed === '' ? '' : `${trimmed}/`;
      }),
  ),

  /**
   * Coarse per-IP ceiling applied to every request, on top of the targeted
   * limiters in `auth/login-attempts.ts` and `contact/contact.service.ts`.
   * Those still do the real work: this one only stops a single address
   * spending the whole API's capacity, and is set high enough that a person
   * using the app never meets it.
   *
   * Counted in process memory, so with more than one container the effective
   * ceiling is the limit times the number of instances. That is accepted
   * here: a per-request round trip to Postgres to make the count exact would
   * cost more than the flood it is meant to absorb, and the endpoints where
   * an exact count matters have their own database-backed limiter.
   *
   * `RATE_LIMIT_MAX=0` turns it off, for a load test or a private deployment
   * that is already limited at the edge.
   */
  RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  RATE_LIMIT_MAX: z.coerce.number().int().nonnegative().default(300),

  /**
   * Ask search engines to stay away: every response carries
   * `X-Robots-Tag: noindex, nofollow`. See `middleware/robots.ts`.
   *
   * For a deployment that must never appear in search results, the AWS
   * sandbox being the one that sets it. Off by default, because the
   * production site lives on being found, and a default of on would take it
   * out of every search engine with nothing visibly broken.
   */
  ROBOTS_NOINDEX: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  /**
   * The first admin, created on startup when the address is not already
   * taken. See `src/auth/bootstrap-admin.ts`.
   *
   * There has to be a way in. Self-service registration is switched off and
   * an `admin` account can only be created by another admin, so a database
   * with no admin in it is a system nobody can administer: no invitations can
   * be sent, and there is no route that mints the first account. That is fine
   * on a developer's machine, where `npm run db:seed` writes one, but the
   * seed refuses to run anywhere else on purpose.
   *
   * Both together or neither. Set one and the process refuses to boot, rather
   * than starting up with half a promise and no admin.
   *
   * The password is only ever read when the account is created. Changing it
   * here later does nothing: a live account's password is not configuration,
   * and a restart that silently reset it would be a way in for anyone who can
   * read the environment.
   */
  ADMIN_EMAIL: z
    .string()
    .trim()
    .pipe(z.email('ADMIN_EMAIL must be an email address').max(254))
    .transform((value) => value.toLowerCase())
    .optional(),
  ADMIN_PASSWORD: z
    .string()
    .min(12, 'ADMIN_PASSWORD must be at least 12 characters')
    .max(128, 'ADMIN_PASSWORD must be at most 128 characters')
    .optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  if (result.data.JWT_ACCESS_SECRET === result.data.JWT_REFRESH_SECRET) {
    throw new Error(
      'Invalid environment configuration:\n  - JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
    );
  }

  if (Boolean(result.data.ADMIN_EMAIL) !== Boolean(result.data.ADMIN_PASSWORD)) {
    throw new Error(
      'Invalid environment configuration:\n  - ADMIN_EMAIL and ADMIN_PASSWORD must be set together',
    );
  }

  if (
    Boolean(result.data.RECAPTCHA_SITE_KEY) !==
    Boolean(result.data.RECAPTCHA_SECRET_KEY)
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY must be set together',
    );
  }

  // Both set would leave which one sends to the order of a ternary in
  // mailer.ts, and a deployment that names two providers has a mistake in it
  // somewhere that nobody would otherwise be told about.
  if (result.data.SES_REGION && result.data.SMTP_HOST) {
    throw new Error(
      'Invalid environment configuration:\n  - SES_REGION and SMTP_HOST are two mail transports; set one of them',
    );
  }

  if (result.data.SES_CONFIGURATION_SET && !result.data.SES_REGION) {
    throw new Error(
      'Invalid environment configuration:\n  - SES_CONFIGURATION_SET needs SES_REGION',
    );
  }

  if (
    Boolean(result.data.S3_ACCESS_KEY_ID) !== Boolean(result.data.S3_SECRET_ACCESS_KEY)
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together, or both left unset to use the instance role',
    );
  }

  return result.data;
}

/** Memoised accessor so modules can read config without threading it through. */
export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

/** Test seam: drops the memoised value so the next `env()` re-reads process.env. */
export function resetEnv(): void {
  cached = undefined;
}
