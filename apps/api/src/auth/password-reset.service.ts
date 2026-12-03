import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { env } from '../config/env';
import { db } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { passwordResetToken } from '../db/schema/password-reset-token';
import { users } from '../db/schema/users';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/http-error';
import { mailer } from '../mail/mailer';
import {
  passwordResetEmail,
  type PasswordResetOrigin,
} from '../mail/templates/password-reset-email';
import { durationToSeconds } from './duration';
import { passwordHasher } from './password';
import { hashToken, revokeAllForUser, type RequestContext } from './tokens.service';

/**
 * Links one account may ask for inside `REQUEST_WINDOW_MINUTES`, the figure in
 * section 7 of `docs/auth-api-design.md`. Counted off the token table, so an
 * admin-sent link uses up one of the three as well; the admin path itself is
 * never held to it.
 */
export const RESET_REQUEST_LIMIT = 3;
const REQUEST_WINDOW_MINUTES = 60;

/**
 * 32 bytes of randomness, hex encoded, as the verification and invitation
 * links do it. Only the SHA-256 reaches the table, so a dump of
 * `password_reset_token` is not a list of ways into every account on it.
 */
function newToken(): string {
  return randomBytes(32).toString('hex');
}

function resetTtlSeconds(): number {
  return durationToSeconds(env().PASSWORD_RESET_TTL);
}

/**
 * Write a token row and mail the link that redeems it.
 *
 * Outstanding links for the same account are left working, for the reason
 * `sendVerificationLink` leaves them: the second request usually comes
 * because the first message is slow, and killing it then is how somebody
 * ends up clicking a dead link that arrived a minute later. They are all
 * spent together the moment any one of them is used, in `resetPassword`.
 *
 * @returns The row's id, for the audit entry an admin-sent link writes.
 * @throws Error When the mailer refuses. The row is left behind: without the
 *   raw token it opens nothing, and it keeps the request throttle honest.
 */
async function sendResetLink(
  user: { id: string; email: string },
  origin: PasswordResetOrigin,
  ctx: RequestContext,
): Promise<string> {
  const raw = newToken();

  const [row] = await db
    .insert(passwordResetToken)
    .values({
      userId: user.id,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + resetTtlSeconds() * 1000),
      requestedIp: ctx.ip ?? null,
    })
    .returning({ id: passwordResetToken.id });

  const link = `${env().WEB_APP_URL}/reset-password?token=${raw}`;

  await mailer().send(
    passwordResetEmail(user.email, link, env().PASSWORD_RESET_TTL, origin),
  );

  return row.id;
}

/**
 * Handle the "Forgot password" form: mail a link if, and only if, the
 * address belongs to an account that can use one.
 *
 * Returns nothing in every case, and the route answers 202 before this has
 * finished. An unknown address, a suspended account and a throttled one all
 * look exactly like success from outside, because this is the one endpoint
 * where saying "no such account" is a free directory of who has signed up,
 * and a 429 here would say the same thing more slowly.
 *
 * A suspended account gets nothing. A reset would let its holder set a
 * password they still cannot sign in with, and mailing them a working link
 * invites a support call nobody can resolve.
 *
 * @param email Already trimmed and lower-cased by `forgotPasswordSchema`.
 * @returns Whether a message was sent. Only tests read it; the route must
 *   never let it reach the response.
 * @throws Error When the mailer refuses. The route logs it, since by then the
 *   caller has their 202.
 */
export async function requestPasswordReset(
  email: string,
  ctx: RequestContext = {},
): Promise<boolean> {
  const [user] = await db
    .select({ id: users.id, email: users.email, disabledAt: users.disabledAt })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (!user || user.disabledAt !== null) {
    return false;
  }

  const since = new Date(Date.now() - REQUEST_WINDOW_MINUTES * 60_000);

  const [recent] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(passwordResetToken)
    .where(
      and(
        eq(passwordResetToken.userId, user.id),
        gte(passwordResetToken.createdAt, since),
      ),
    );

  // Silently, as the table in the design doc says. Sending mail on demand to
  // an address somebody else typed is an inbox flood for the asking.
  if ((recent?.total ?? 0) >= RESET_REQUEST_LIMIT) {
    return false;
  }

  await sendResetLink(user, 'self', ctx);

  return true;
}

/**
 * Send somebody a reset link from the user directory.
 *
 * The admin never sees the token and never chooses the password, for the
 * reason an invitation works the same way: an admin who could set a
 * password could sign in as the person, and the audit trail would credit
 * them with whatever was done next. What the admin can do is put a link in
 * the account holder's own inbox.
 *
 * Nothing is revoked yet. The current password keeps working until the link
 * is used, so an admin pressing the button by mistake costs the user one
 * puzzling email rather than a lockout. Somebody who wants an account
 * stopped at once has Suspend for that.
 *
 * Not throttled by `RESET_REQUEST_LIMIT`, which exists to stop strangers
 * flooding an inbox. Admins are not strangers, and a user who has spent their
 * three tries is exactly who ends up asking an admin.
 *
 * An admin may send one to their own account. It is the same link the
 * "Forgot password" form would mail them.
 *
 * @param userId The account the link is for.
 * @param actorUserId The admin, for the audit row.
 * @throws NotFoundError When no account has that id.
 * @throws ConflictError When the account is suspended: restore it first, or
 *   the holder is handed a password they cannot sign in with.
 * @throws Error When the mailer refuses. Unlike the self-service form this is
 *   allowed to fail loudly, since the admin is waiting to hear that it went.
 */
export async function sendAdminPasswordReset(
  userId: string,
  actorUserId: string,
  ctx: RequestContext = {},
): Promise<void> {
  const [user] = await db
    .select({ id: users.id, email: users.email, disabledAt: users.disabledAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    throw new NotFoundError(`No user with id ${userId}`);
  }

  if (user.disabledAt !== null) {
    throw new ConflictError(
      'That account is suspended. Restore it before sending a password reset.',
    );
  }

  const tokenId = await sendResetLink(user, 'admin', ctx);

  // After the send, so the trail only claims a link went out once the relay
  // has accepted it. The token's id rather than the user's, so a later
  // `password_reset.complete` can be matched to the request that led to it.
  await db.insert(auditLog).values({
    actorUserId,
    action: 'password_reset.send',
    entityType: 'password_reset_token',
    entityId: tokenId,
    afterData: { userId: user.id, email: user.email },
    ipAddress: ctx.ip ?? null,
  });
}

/** The one answer every unusable link gets, whatever is wrong with it. */
const INVALID_LINK = 'That reset link is invalid or has expired';

/** What {@link isRedeemable} reads off a token row and the account it is for. */
interface RedeemableFields {
  usedAt: Date | null;
  expiresAt: Date;
  disabledAt: Date | null;
}

/**
 * Whether a reset link can still be spent: it matched a row, nobody has used
 * it, it is in date, and the account has not been suspended since it was sent.
 *
 * Asked twice by {@link resetPassword}, once before the hash and once under the
 * row lock, and both answers have to come from the same rule. Two copies of it
 * is how the cheap check comes to wave through a link the locked one refuses.
 *
 * @param row The row behind the presented token, or undefined when the hash
 *   matched nothing.
 */
function isRedeemable<T extends RedeemableFields>(row: T | undefined): row is T {
  return (
    row !== undefined &&
    row.usedAt === null &&
    row.expiresAt.getTime() > Date.now() &&
    row.disabledAt === null
  );
}

/**
 * Redeem a reset link: set the new password and end every session.
 *
 * The link is checked before the new password is hashed, by a plain read with
 * no lock. The route is anonymous and has no captcha, and hashing first let
 * anybody holding a made-up token in the right shape spend an Argon2 run (19
 * MiB, two passes) of the server's time per request, which on one small task
 * is a cheap way to take the API down. A link that does not work now costs one
 * indexed lookup.
 *
 * Then one transaction with the token row locked, so two submissions of the
 * same link cannot both set a password; the link is checked again there,
 * because it may have been spent while the hash ran. Every other outstanding
 * link for the account is spent with it: they were all asking for the same
 * thing, and one left lying in an inbox is a second way in that nobody
 * remembers exists.
 *
 * Every refresh token the user holds is revoked, the current browser's
 * included. A reset is how somebody recovers from a compromise, and one that
 * leaves the intruder's session running has not recovered anything. The
 * route answers 204 rather than signing anybody in, so the next thing the
 * visitor does is prove they know the password they just chose.
 *
 * `email_verified_at` is stamped if it was empty. The link arrived at that
 * address and was opened, which is the proof `/auth/verify-email` asks for,
 * and making somebody verify straight after would be ceremony.
 *
 * @param raw The token from the link.
 * @param newPassword Already length-checked by `resetPasswordSchema`.
 * @throws BadRequestError When the token is unknown, expired, already used,
 *   or belongs to an account that has since been suspended. One message for
 *   all of them: knowing which kind of bad a link is helps only somebody who
 *   should not be holding it.
 */
export async function resetPassword(
  raw: string,
  newPassword: string,
  ctx: RequestContext = {},
): Promise<void> {
  const tokenHash = hashToken(raw);

  const [candidate] = await db
    .select({
      usedAt: passwordResetToken.usedAt,
      expiresAt: passwordResetToken.expiresAt,
      disabledAt: users.disabledAt,
    })
    .from(passwordResetToken)
    .innerJoin(users, eq(users.id, passwordResetToken.userId))
    .where(eq(passwordResetToken.tokenHash, tokenHash))
    .limit(1);

  if (!isRedeemable(candidate)) {
    throw new BadRequestError(INVALID_LINK);
  }

  // Outside the transaction: Argon2id is slow on purpose, and holding a row
  // lock for the length of a hash is how a queue forms behind it.
  const passwordHash = await passwordHasher.hash(newPassword);

  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: passwordResetToken.id,
        userId: passwordResetToken.userId,
        usedAt: passwordResetToken.usedAt,
        expiresAt: passwordResetToken.expiresAt,
        disabledAt: users.disabledAt,
      })
      .from(passwordResetToken)
      .innerJoin(users, eq(users.id, passwordResetToken.userId))
      .where(eq(passwordResetToken.tokenHash, tokenHash))
      .for('update', { of: passwordResetToken })
      .limit(1);

    if (!isRedeemable(row)) {
      throw new BadRequestError(INVALID_LINK);
    }

    await tx
      .update(passwordResetToken)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetToken.userId, row.userId),
          isNull(passwordResetToken.usedAt),
        ),
      );

    await tx
      .update(users)
      .set({
        passwordHash,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, row.userId));

    await revokeAllForUser(tx, row.userId);

    await tx.insert(auditLog).values({
      actorUserId: row.userId,
      action: 'password_reset.complete',
      entityType: 'password_reset_token',
      entityId: row.id,
      afterData: { userId: row.userId },
      ipAddress: ctx.ip ?? null,
    });
  });
}
