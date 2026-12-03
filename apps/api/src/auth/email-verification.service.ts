import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { env } from '../config/env';
import { db } from '../db/client';
import { emailVerificationToken } from '../db/schema/email-verification-token';
import { users } from '../db/schema/users';
import { BadRequestError, TooManyRequestsError } from '../errors/http-error';
import { mailer } from '../mail/mailer';
import { verificationEmail } from '../mail/templates/verification-email';
import { durationToSeconds } from './duration';
import { hashToken, type RequestContext } from './tokens.service';

/** Links a visitor may ask for inside `RESEND_WINDOW_MINUTES`. */
const RESEND_LIMIT = 3;
const RESEND_WINDOW_MINUTES = 60;

/**
 * 32 bytes of randomness, hex encoded.
 *
 * Not a JWT, unlike the access and refresh tokens. There is nothing to carry:
 * the link stands for one row in one table, so an opaque random string is the
 * whole requirement and it keeps a token that travels through email, mail
 * clients and proxy logs from also being a readable statement about the user.
 */
function newToken(): string {
  return randomBytes(32).toString('hex');
}

function verificationTtlSeconds(): number {
  return durationToSeconds(env().EMAIL_VERIFICATION_TTL);
}

/**
 * Mint a link and mail it.
 *
 * Existing unused tokens are deliberately left alone. Invalidating them would
 * break the first link the moment someone presses "Resend email", which is
 * exactly when the first one is most likely to be sitting in a slow inbox and
 * about to arrive.
 *
 * @param user Who to send to. Already known to be unverified by the caller.
 * @param ctx Request metadata recorded on the row.
 * @throws Error When the mailer refuses, which in production means no provider
 *   is configured. The row is written first and left behind on purpose: a
 *   token nobody received is harmless, and it keeps the throttle honest.
 */
export async function sendVerificationLink(
  user: { id: string; email: string },
  ctx: RequestContext = {},
): Promise<void> {
  const raw = newToken();

  await db.insert(emailVerificationToken).values({
    userId: user.id,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + verificationTtlSeconds() * 1000),
    requestedIp: ctx.ip ?? null,
  });

  const link = `${env().WEB_APP_URL}/verify-email/confirm?token=${raw}`;

  await mailer().send(
    verificationEmail(user.email, link, env().EMAIL_VERIFICATION_TTL),
  );
}

/**
 * Send another link, at the visitor's request.
 *
 * @param userId The caller, from their access token.
 * @throws TooManyRequestsError Once `RESEND_LIMIT` links have been asked for
 *   inside the window. Sending mail on demand to an arbitrary address is a
 *   free amplifier for whoever wants to flood an inbox, so the ceiling is per
 *   user and low.
 */
export async function resendVerificationLink(
  userId: string,
  ctx: RequestContext = {},
): Promise<{ alreadyVerified: boolean }> {
  const [user] = await db
    .select({ id: users.id, email: users.email, verifiedAt: users.emailVerifiedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  // No row means the account went away between the token being signed and this
  // call. Nothing to send, and nothing worth telling the caller.
  if (!user || user.verifiedAt !== null) {
    return { alreadyVerified: true };
  }

  const since = new Date(Date.now() - RESEND_WINDOW_MINUTES * 60 * 1000);

  const [recent] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(emailVerificationToken)
    .where(
      and(
        eq(emailVerificationToken.userId, userId),
        gte(emailVerificationToken.createdAt, since),
      ),
    );

  if ((recent?.total ?? 0) >= RESEND_LIMIT) {
    throw new TooManyRequestsError(
      'Too many verification emails requested. Please try again later.',
      RESEND_WINDOW_MINUTES * 60,
    );
  }

  await sendVerificationLink({ id: user.id, email: user.email }, ctx);

  return { alreadyVerified: false };
}

/**
 * Redeem a link.
 *
 * The whole thing is one transaction so a token cannot be spent twice by two
 * simultaneous clicks: the row is locked, checked and stamped together.
 *
 * Re-verifying an already-verified account succeeds rather than failing. Mail
 * clients prefetch links, people press back and click again, and none of that
 * should present someone with an error about an account that is in exactly the
 * state they wanted.
 *
 * @param raw The token from the link.
 * @returns The user the link belonged to, so the caller can return a fresh
 *   profile without a second read.
 * @throws BadRequestError When the token is unknown, expired or already spent.
 *   One message for all three: a caller holding a bad token learns nothing
 *   useful from knowing which kind of bad it is.
 */
export async function confirmEmail(raw: string): Promise<{ userId: string }> {
  const tokenHash = hashToken(raw);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(emailVerificationToken)
      .where(eq(emailVerificationToken.tokenHash, tokenHash))
      .for('update')
      .limit(1);

    if (!row || row.usedAt !== null || row.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestError('That verification link is invalid or has expired');
    }

    await tx
      .update(emailVerificationToken)
      .set({ usedAt: new Date() })
      .where(eq(emailVerificationToken.id, row.id));

    // Only stamp an address that is not already verified, so the timestamp
    // keeps meaning "when this was first confirmed".
    await tx
      .update(users)
      .set({ emailVerifiedAt: new Date() })
      .where(and(eq(users.id, row.userId), isNull(users.emailVerifiedAt)));

    return { userId: row.userId };
  });
}
