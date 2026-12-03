import type {
  AccessTokenClaims,
  RefreshTokenClaims,
  UserRole,
} from '@social-contracts/shared/api-types';
import { randomUUID, createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db, type Tx } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { refreshTokens } from '../db/schema/refresh-tokens';
import { users } from '../db/schema/users';
import { UnauthenticatedError } from '../errors/http-error';
import { durationToSeconds } from './duration';
import { jose } from './jose';

export interface RequestContext {
  ip?: string;
  userAgent?: string;
}

export interface IssuedRefreshToken {
  /** The compact JWT. Goes in the cookie and is never stored. */
  raw: string;
  id: string;
  expiresAt: Date;
}

/**
 * Rotation reports failure by return value instead of throwing from inside the
 * transaction.
 *
 * A throw inside `db.transaction` triggers a ROLLBACK, which would silently
 * undo the chain revocation and the audit row that reuse detection just wrote.
 * The transaction has to commit first; only then does the caller turn the
 * failure into a 401.
 */
type RotationFailure = 'invalid' | 'expired' | 'reuse' | 'disabled';

type RotationOutcome =
  { ok: true; value: RotationResult } | { ok: false; reason: RotationFailure };

export interface RotationResult {
  accessToken: string;
  expiresIn: number;
  refresh: IssuedRefreshToken;
  user: { id: string; role: UserRole };
  /** Carried through from the presented token so the replacement cookie
   * keeps the persistence the visitor originally chose. */
  persistent: boolean;
}

const encoder = new TextEncoder();

function accessKey(): Uint8Array {
  return encoder.encode(env().JWT_ACCESS_SECRET);
}

function refreshKey(): Uint8Array {
  return encoder.encode(env().JWT_REFRESH_SECRET);
}

/**
 * Reduce a refresh token to the digest that is stored in its place.
 *
 * Only the SHA-256 of a refresh token is stored. A dump of `refresh_tokens`
 * therefore gives an attacker nothing they can present to `/auth/refresh`.
 * A plain hash is right here, unlike for passwords: the input is 200+ bits of
 * server-generated entropy, so there is nothing to brute force and no salt or
 * work factor is needed.
 *
 * @param raw The compact JWT exactly as it travels in the cookie.
 * @returns A hex-encoded SHA-256 digest, the value in `refresh_tokens.token_hash`.
 */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** The configured access-token lifetime, as the `expiresIn` the client sees. */
export function accessTokenTtlSeconds(): number {
  return durationToSeconds(env().JWT_ACCESS_TTL);
}

/** The configured refresh-token lifetime, used for `expires_at` and `maxAge`. */
export function refreshTokenTtlSeconds(): number {
  return durationToSeconds(env().JWT_REFRESH_TTL);
}

/**
 * Sign a short-lived access token for a user.
 *
 * The payload stays deliberately minimal: `sub`, `role` and `ver`, plus the
 * registered claims. Anything else a client needs comes from `GET /auth/me`,
 * where it cannot go stale inside the token's lifetime.
 *
 * It takes the user row rather than a pre-computed pair, so that adding a
 * claim is a change here and nowhere else. Every caller already has the row
 * in hand.
 *
 * @param user The user the token speaks for; `role` and the verified flag are
 *   embedded so request handling never needs a database read.
 * @returns The compact JWT, ready for an `Authorization: Bearer` header.
 */
export async function signAccessToken(user: {
  id: string;
  role: UserRole;
  emailVerifiedAt: Date | null;
}): Promise<string> {
  const config = env();

  const { SignJWT } = await jose();

  return new SignJWT({ role: user.role, ver: user.emailVerifiedAt !== null })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setJti(randomUUID())
    .setIssuer(config.JWT_ISSUER)
    .setAudience(config.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(config.JWT_ACCESS_TTL)
    .sign(accessKey());
}

/**
 * Verify an access token's signature, issuer, audience and expiry.
 *
 * Expiry is reported with a distinct message so the Angular interceptor can
 * tell "refresh me" apart from "your credentials are wrong" and avoid bouncing
 * the user to the login screen on a token that is merely stale.
 *
 * @param token The compact JWT from the `Authorization` header.
 * @returns The verified claims, including `sub` and `role`.
 * @throws UnauthenticatedError On any failure. The message distinguishes an
 *   expired token from an invalid one; the status does not.
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  const config = env();
  const { jwtVerify } = await jose();

  try {
    const { payload } = await jwtVerify(token, accessKey(), {
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    });

    return payload as unknown as AccessTokenClaims;
  } catch (error) {
    const expired =
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: string }).code === 'ERR_JWT_EXPIRED';

    throw new UnauthenticatedError(
      expired ? 'Access token expired' : 'Invalid access token',
    );
  }
}

/**
 * Mint a refresh token and record its hash.
 *
 * @param tx The caller's transaction handle, so the insert commits atomically
 *   with whatever prompted it, for example the `last_login_at` update during
 *   login.
 * @param userId The user the token belongs to.
 * @param ctx Request metadata recorded on the row for later auditing.
 * @param persistent Whether the cookie this token goes into should outlive the
 *   browser session. Recorded as the `per` claim rather than on the row: the
 *   rotation path verifies the presented token before it reads any row, so the
 *   claim is the one place the answer is already in hand.
 * @returns The raw compact JWT (for the cookie; it is never stored), the row
 *   id and the expiry.
 */
export async function issueRefreshToken(
  tx: Tx,
  userId: string,
  ctx: RequestContext = {},
  persistent = true,
): Promise<IssuedRefreshToken> {
  const config = env();
  const { SignJWT } = await jose();
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + refreshTokenTtlSeconds() * 1000);

  const raw = await new SignJWT({ per: persistent })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setJti(id)
    .setIssuer(config.JWT_ISSUER)
    .setAudience(config.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(config.JWT_REFRESH_TTL)
    .sign(refreshKey());

  await tx.insert(refreshTokens).values({
    id,
    userId,
    tokenHash: hashToken(raw),
    expiresAt,
    createdByIp: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
  });

  return { raw, id, expiresAt };
}

/**
 * Revoke every live refresh token a user holds, across all their devices.
 *
 * @param tx The caller's transaction handle; revocation must commit or roll
 *   back together with whatever triggered it.
 * @param userId The user whose sessions are being cut.
 */
export async function revokeAllForUser(tx: Tx, userId: string): Promise<void> {
  await tx
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

/**
 * Rotate a refresh token: revoke the presented one and issue its successor.
 *
 * The old row is revoked and linked to its replacement, so the chain stays
 * walkable for auditing. Presenting an already-revoked token means the raw
 * string leaked, and the whole chain is destroyed in response.
 *
 * @param raw The compact JWT read from the refresh cookie.
 * @param ctx Request metadata, recorded on the replacement row and in the
 *   audit trail when reuse is detected.
 * @returns A fresh access token, the replacement refresh token and the user
 *   it belongs to, re-read from the database so a role change is picked up.
 * @throws UnauthenticatedError For every failure: forged, expired, unknown,
 *   already revoked or belonging to a disabled account. One message covers
 *   all of them, because telling a caller which it was is free reconnaissance.
 */
export async function rotateRefreshToken(
  raw: string,
  ctx: RequestContext = {},
): Promise<RotationResult> {
  const config = env();
  const { jwtVerify } = await jose();

  // Signature and expiry first: a forged or stale token is rejected here,
  // before any connection is taken from the pool.
  let claims: RefreshTokenClaims;
  try {
    const { payload } = await jwtVerify(raw, refreshKey(), {
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
    });
    claims = payload as unknown as RefreshTokenClaims;
  } catch {
    throw new UnauthenticatedError('Invalid refresh token');
  }

  const tokenHash = hashToken(raw);

  const outcome = await db.transaction<RotationOutcome>(async (tx) => {
    // FOR UPDATE serialises concurrent refreshes. Without it two callers both
    // read an unrevoked row, both rotate, and the loser then looks like a
    // thief to the reuse check below.
    const [row] = await tx
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .for('update')
      .limit(1);

    if (!row) {
      return { ok: false, reason: 'invalid' };
    }

    if (row.revokedAt !== null) {
      // Reuse: this token was already rotated away, so the raw string leaked.
      // The real user cannot be told apart from the thief, so cut both. These
      // writes must survive, which is why this returns rather than throws.
      await revokeAllForUser(tx, row.userId);
      await tx.insert(auditLog).values({
        actorUserId: row.userId,
        action: 'refresh_token.reuse_detected',
        entityType: 'refresh_tokens',
        entityId: row.id,
        afterData: {
          rotatedAt: row.revokedAt.toISOString(),
          replacedById: row.replacedById,
          presentedFromIp: ctx.ip ?? null,
          presentedUserAgent: ctx.userAgent ?? null,
        },
        ipAddress: ctx.ip ?? null,
      });

      return { ok: false, reason: 'reuse' };
    }

    if (row.expiresAt.getTime() <= Date.now()) {
      return { ok: false, reason: 'expired' };
    }

    const [user] = await tx
      .select({
        id: users.id,
        role: users.role,
        emailVerifiedAt: users.emailVerifiedAt,
        disabledAt: users.disabledAt,
      })
      .from(users)
      .where(eq(users.id, row.userId))
      .limit(1);

    if (!user || user.disabledAt !== null) {
      await revokeAllForUser(tx, row.userId);
      return { ok: false, reason: 'disabled' };
    }

    // `?? true` covers tokens minted before the claim existed, which were
    // all written into persistent cookies.
    const persistent = claims.per ?? true;
    const replacement = await issueRefreshToken(tx, user.id, ctx, persistent);

    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date(), replacedById: replacement.id })
      .where(eq(refreshTokens.id, row.id));

    const accessToken = await signAccessToken(user);

    return {
      ok: true,
      value: {
        accessToken,
        expiresIn: accessTokenTtlSeconds(),
        refresh: replacement,
        user: { id: user.id, role: user.role },
        persistent,
      },
    };
  });

  if (!outcome.ok) {
    if (outcome.reason === 'reuse') {
      logger.warn(
        { userId: claims.sub, tokenId: claims.jti, ip: ctx.ip },
        'Refresh token reuse detected, revoked every session for this user',
      );
    }

    // One message for every failure. Telling a caller whether a token was
    // unknown, expired or already revoked is free reconnaissance.
    throw new UnauthenticatedError('Invalid refresh token');
  }

  return outcome.value;
}

/**
 * Revoke the token behind a cookie, as logout.
 *
 * Silent when the token is missing, unknown or already revoked: a client
 * asking to log out should never be told it failed.
 *
 * @param raw The compact JWT from the cookie, or undefined when the request
 *   carried none.
 * @param options Set `allDevices` to revoke every session the user has, not
 *   just the one presenting the cookie.
 */
export async function revokeRefreshToken(
  raw: string | undefined,
  options: { allDevices?: boolean } = {},
): Promise<void> {
  if (!raw) {
    return;
  }

  const tokenHash = hashToken(raw);

  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: refreshTokens.id, userId: refreshTokens.userId })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!row) {
      return;
    }

    if (options.allDevices) {
      await revokeAllForUser(tx, row.userId);
      return;
    }

    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt)));
  });
}
