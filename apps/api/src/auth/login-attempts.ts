import { and, count, eq, gt, max, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { authLoginAttempt } from '../db/schema/auth-login-attempt';
import { TooManyRequestsError } from '../errors/http-error';
import type { RequestContext } from './tokens.service';

/**
 * Rate limiting for the auth endpoints, counted in Postgres rather than in
 * process memory. Two reasons: the attempt log is required anyway, and a
 * database counter stays correct when the API runs as more than one container,
 * which an in-process counter does not.
 *
 * The queries below are covered by the existing indexes
 * `idx_login_attempt_email` and `idx_login_attempt_ip`, each
 * `(key, attempted_at DESC)`, which matches equality on the key plus a range
 * on the timestamp.
 */
export const LIMITS = {
  identifier: { max: 5, windowMinutes: 15 },
  ip: { max: 20, windowMinutes: 15 },
  register: { max: 5, windowMinutes: 60 },
} as const;

/** Which endpoint produced the row. Login and registration count separately. */
export type AttemptKind = 'login' | 'register';

export type FailureReason =
  'bad_credentials' | 'unknown_user' | 'account_disabled' | 'rate_limited' | 'conflict';

function windowStart(minutes: number): Date {
  return new Date(Date.now() - minutes * 60_000);
}

type KeyColumn =
  typeof authLoginAttempt.emailAttempted | typeof authLoginAttempt.ipAddress;

/**
 * The moment of the most recent successful login for this key, or null when
 * there has never been one.
 */
async function lastSuccessAt(column: KeyColumn, value: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: max(authLoginAttempt.attemptedAt) })
    .from(authLoginAttempt)
    .where(
      and(
        eq(column, value),
        eq(authLoginAttempt.kind, 'login'),
        eq(authLoginAttempt.wasSuccessful, true),
      ),
    );

  return row?.at ?? null;
}

/**
 * Failed logins since the last successful one, capped at the window. A
 * successful login therefore genuinely clears the count: only failures newer
 * than it are seen, so four failures, a success and four more failures leaves
 * the counter at four, not eight.
 */
async function countFailures(
  column: KeyColumn,
  value: string,
  minutes: number,
): Promise<number> {
  const success = await lastSuccessAt(column, value);
  const floor = windowStart(minutes);
  const since = success && success > floor ? success : floor;

  const [row] = await db
    .select({ total: count() })
    .from(authLoginAttempt)
    .where(
      and(
        eq(column, value),
        eq(authLoginAttempt.kind, 'login'),
        eq(authLoginAttempt.wasSuccessful, false),
        gt(authLoginAttempt.attemptedAt, since),
      ),
    );

  return row?.total ?? 0;
}

/**
 * Write one row to the attempt log.
 *
 * Called on success and failure alike; the limiters and the audit trail both
 * read from the same table, so the row is written even when nobody is close
 * to a threshold.
 *
 * @param input What happened. `kind` defaults to `login`; `identifier` is
 *   the submitted email address, stored verbatim.
 */
export async function record(input: {
  kind?: AttemptKind;
  identifier?: string;
  userId?: string | null;
  ip?: string;
  userAgent?: string;
  wasSuccessful: boolean;
  failureReason?: FailureReason;
}): Promise<void> {
  await db.insert(authLoginAttempt).values({
    kind: input.kind ?? 'login',
    // Stored verbatim, including addresses that match no account. Resolving
    // the submission to a user first and logging that user's email would
    // count nothing at all for the misses, which is exactly what credential
    // stuffing produces, and would leave it throttled by IP alone.
    emailAttempted: input.identifier ?? null,
    userId: input.userId ?? null,
    ipAddress: input.ip ?? null,
    userAgent: input.userAgent ?? null,
    wasSuccessful: input.wasSuccessful,
    failureReason: input.failureReason ?? null,
  });
}

/**
 * Refuse a login attempt when either counter is over its threshold.
 *
 * Only failures since the most recent success are counted, so the effective
 * window is "failures since the last success", capped at the window length.
 * Call before verifying the password: a locked identifier must not learn
 * whether its credentials were right.
 *
 * @param identifier The submitted email address, already lower-cased.
 * @param ctx The request's IP, for the per-IP counter. No IP, no IP counting.
 * @throws TooManyRequestsError When a threshold is hit. The refusal itself is
 *   recorded as a failure, so hammering a locked account extends the lock.
 */
export async function assertNotLocked(
  identifier: string,
  ctx: RequestContext,
): Promise<void> {
  const [byIdentifier, byIp] = await Promise.all([
    countFailures(
      authLoginAttempt.emailAttempted,
      identifier,
      LIMITS.identifier.windowMinutes,
    ),
    ctx.ip
      ? countFailures(authLoginAttempt.ipAddress, ctx.ip, LIMITS.ip.windowMinutes)
      : Promise.resolve(0),
  ]);

  const tripped = byIdentifier >= LIMITS.identifier.max || byIp >= LIMITS.ip.max;

  if (!tripped) {
    return;
  }

  await record({
    identifier,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    wasSuccessful: false,
    failureReason: 'rate_limited',
  });

  throw new TooManyRequestsError(
    'Too many failed sign-in attempts. Please try again later.',
    LIMITS.identifier.windowMinutes * 60,
  );
}

/**
 * Refuse a registration attempt when this IP has already made
 * `LIMITS.register.max` of them inside the window.
 *
 * Attempts, not successes: every call to the endpoint costs an Argon2 hash,
 * so failed attempts are exactly as worth throttling as successful ones.
 * Call before hashing for the same reason.
 *
 * @param ctx The request's IP. Without one there is nothing to count against,
 *   and the attempt passes.
 * @throws TooManyRequestsError When the threshold is hit. The refusal is
 *   recorded and counts toward the next window.
 */
export async function assertRegistrationAllowed(ctx: RequestContext): Promise<void> {
  if (!ctx.ip) {
    return;
  }

  const [row] = await db
    .select({ total: count() })
    .from(authLoginAttempt)
    .where(
      and(
        eq(authLoginAttempt.ipAddress, ctx.ip),
        eq(authLoginAttempt.kind, 'register'),
        gt(authLoginAttempt.attemptedAt, windowStart(LIMITS.register.windowMinutes)),
      ),
    );

  if ((row?.total ?? 0) < LIMITS.register.max) {
    return;
  }

  await record({
    kind: 'register',
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    wasSuccessful: false,
    failureReason: 'rate_limited',
  });

  throw new TooManyRequestsError(
    'Too many registration attempts. Please try again later.',
    LIMITS.register.windowMinutes * 60,
  );
}

/**
 * Delete attempt rows older than the retention period.
 *
 * The schema comment on the table asks for 90 days. Meant to be called by the
 * nightly purge job once that exists; nothing else should need it.
 *
 * @param days Retention in days. The default is the contractual 90.
 */
export async function purgeOlderThan(days = 90): Promise<void> {
  await db.execute(
    sql`DELETE FROM auth_login_attempt WHERE attempted_at < now() - make_interval(days => ${days})`,
  );
}
