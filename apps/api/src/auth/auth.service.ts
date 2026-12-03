import type {
  AuthTokenResponse,
  AuthenticatedUser,
} from '@social-contracts/shared/api-types';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { userProfile } from '../db/schema/user-profile';
import { users, type User } from '../db/schema/users';
import { ConflictError, UnauthenticatedError } from '../errors/http-error';
import type { LoginInput, RegisterInput } from './auth.schemas';
import * as attempts from './login-attempts';
import { passwordHasher } from './password';
import {
  accessTokenTtlSeconds,
  issueRefreshToken,
  signAccessToken,
  type IssuedRefreshToken,
  type RequestContext,
} from './tokens.service';

/**
 * What the service hands back to a route after a successful register or
 * login: the response body plus the refresh token the route must turn into
 * a cookie.
 */
export interface AuthResult extends AuthTokenResponse {
  /** Handed to the route so it can set the cookie. Never serialised. */
  refresh: IssuedRefreshToken;
}

/**
 * Project a `users` row onto the shape the API exposes.
 *
 * The mapping is explicit, field by field, so a new column added to the table
 * never leaks into a response by accident. `passwordHash` in particular must
 * stay behind.
 *
 * @param row The full database row.
 * @param profileCompletedAt From the `user_profile` row, which lives in
 *   another table, so the caller has to look it up and pass it in. Undefined
 *   is read as "no profile", which is correct for a registration: the account
 *   is seconds old and cannot have one.
 * @returns The public view of the user, with dates as ISO strings.
 */
export function toAuthenticatedUser(
  row: User,
  profileCompletedAt?: Date | null,
): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    onboardingCompletedAt: profileCompletedAt?.toISOString() ?? null,
  };
}

/**
 * Sign a user in with an email address and password.
 *
 * Every failure path returns the same message and the same status. Unknown
 * user, wrong password and disabled account are deliberately indistinguishable
 * to the caller; only `auth_login_attempt.failure_reason` records which one it
 * actually was.
 *
 * @param input The validated request body. The address arrives lower-cased
 *   from the schema, so the lookup matches case insensitively.
 * @param ctx Request metadata for the attempt log and the refresh-token row.
 * @returns Tokens and the user's profile, plus the refresh token the route
 *   turns into a cookie whose persistence follows `input.rememberMe`.
 *   `last_login_at` is stamped as part
 *   of the same transaction that issues the refresh token, so a caller that
 *   sees a token can rely on the timestamp having moved. `updated_at` moves
 *   too, by database trigger rather than by this code.
 * @throws UnauthenticatedError With one generic message for every failure.
 * @throws TooManyRequestsError When the identifier or the IP has too many
 *   recent failures; surfaces as a 429 with a Retry-After header.
 */
export async function login(
  input: LoginInput,
  ctx: RequestContext,
): Promise<AuthResult> {
  const identifier = input.email;

  await attempts.assertNotLocked(identifier, ctx);

  // One query rather than two: the profile timestamp goes out on the same
  // response, and a left join costs nothing next to the Argon2 verify below.
  const [found] = await db
    .select({ user: users, profileCompletedAt: userProfile.completedAt })
    .from(users)
    .leftJoin(userProfile, eq(userProfile.userId, users.id))
    .where(sql`lower(${users.email}) = ${identifier}`)
    .limit(1);

  const row = found?.user;

  // No early return when the user is missing. Skipping the hash would answer
  // in about a millisecond instead of about fifty, and that gap alone is
  // enough to enumerate which addresses have accounts.
  const passwordOk = row
    ? await passwordHasher.verify(row.passwordHash, input.password)
    : await passwordHasher.verifyDummy(input.password).then(() => false);

  const disabled = row?.disabledAt != null;

  if (!row || !passwordOk || disabled) {
    await attempts.record({
      identifier,
      userId: row?.id ?? null,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      wasSuccessful: false,
      failureReason: !row
        ? 'unknown_user'
        : disabled
          ? 'account_disabled'
          : 'bad_credentials',
    });

    throw new UnauthenticatedError('Invalid email or password');
  }

  await attempts.record({
    identifier,
    userId: row.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    wasSuccessful: true,
  });

  return db.transaction(async (tx) => {
    // `updated_at` is deliberately absent from this set. The
    // `trg_users_updated_at` trigger added in migration 0005 maintains it on
    // every UPDATE, so setting it here would be redundant and would drift the
    // moment someone edits one and not the other. `.returning()` reads the
    // post-trigger row, so `updated` already carries the new value.
    const [updated] = await tx
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, row.id))
      .returning();

    const refresh = await issueRefreshToken(tx, row.id, ctx, input.rememberMe);
    const accessToken = await signAccessToken(updated ?? row);

    return {
      accessToken,
      expiresIn: accessTokenTtlSeconds(),
      user: toAuthenticatedUser(updated ?? row, found?.profileCompletedAt),
      refresh,
    };
  });
}

/**
 * Create a self-service account. Always a `user`.
 *
 * A `role` in the body is ignored rather than rejected: silently dropping it
 * is safer than confirming the field is recognised. Analyst and admin accounts
 * only ever come from an admin invitation.
 *
 * @param input The validated request body; the address arrives already
 *   trimmed and lower-cased by the schema.
 * @param ctx Request metadata for the rate limiter and the refresh-token row.
 * @returns Tokens and the new user's profile, exactly as login would return.
 * @throws ConflictError When the address already has an account. This does
 *   tell the caller that a given address is registered, which the old
 *   username-or-email wording could stay vague about. There is no way around
 *   it while registration is self-service and instant: any response that lets
 *   an honest visitor know to go and log in tells an attacker the same thing.
 *   The per-IP registration limiter is what makes harvesting expensive.
 * @throws TooManyRequestsError When this IP has attempted too many
 *   registrations inside the window.
 */
export async function register(
  input: RegisterInput,
  ctx: RequestContext,
): Promise<AuthResult> {
  // Before the hash on purpose: every attempt costs an Argon2 run, so the
  // limiter has to sit in front of the expensive part to be worth anything.
  await attempts.assertRegistrationAllowed(ctx);

  const passwordHash = await passwordHasher.hash(input.password);

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({
          email: input.email,
          passwordHash,
          displayName: input.displayName ?? null,
          role: 'user',
        })
        .returning();

      const refresh = await issueRefreshToken(tx, row.id, ctx);
      const accessToken = await signAccessToken(row);

      return {
        accessToken,
        expiresIn: accessTokenTtlSeconds(),
        user: toAuthenticatedUser(row),
        refresh,
      };
    });

    // After the commit, so a rolled-back registration is never counted as one.
    await attempts.record({
      kind: 'register',
      identifier: input.email,
      userId: result.user.id,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      wasSuccessful: true,
    });

    return result;
  } catch (error) {
    // Caught rather than pre-checked: a SELECT before the INSERT races, and
    // the unique index `users_email_key` is the real guarantee either way.
    if (isUniqueViolation(error)) {
      await attempts.record({
        kind: 'register',
        identifier: input.email,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        wasSuccessful: false,
        failureReason: 'conflict',
      });

      throw new ConflictError('That email address is already in use');
    }

    throw error;
  }
}

/**
 * Load the profile behind a verified token, for `GET /auth/me` and the
 * refresh flow.
 *
 * @param userId The `sub` claim of an already-verified token.
 * @returns The user's public profile.
 * @throws UnauthenticatedError When the row is gone or the account has been
 *   disabled since the token was issued. A deleted user's token still carries
 *   a valid signature; this is where it stops working.
 */
export async function findAuthenticatedUser(
  userId: string,
): Promise<AuthenticatedUser> {
  const [found] = await db
    .select({ user: users, profileCompletedAt: userProfile.completedAt })
    .from(users)
    .leftJoin(userProfile, eq(userProfile.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!found || found.user.disabledAt !== null) {
    throw new UnauthenticatedError();
  }

  return toAuthenticatedUser(found.user, found.profileCompletedAt);
}
