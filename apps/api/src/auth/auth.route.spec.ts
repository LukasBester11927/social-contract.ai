import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { registerSchema } from './auth.schemas';
import * as authService from './auth.service';
import { sendVerificationLink } from './email-verification.service';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { authLoginAttempt } from '../db/schema/auth-login-attempt';
import { refreshTokens } from '../db/schema/refresh-tokens';
import { setMailer, type MailMessage } from '../mail/mailer';

/**
 * These exercise a real Postgres. When no database is reachable the whole
 * block is skipped rather than failed, so `npm test` still passes for someone
 * who has not run `npm run db:up`.
 */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const PREFIX = '/api';

/** Everything the code tried to send, newest last. */
const sent: MailMessage[] = [];

setMailer({
  async send(message) {
    sent.push(message);
  },
});

/** Pull the token out of the link in the most recent message. */
function lastVerificationToken(): string {
  const body = sent.at(-1)?.body ?? '';
  const match = body.match(/token=([a-f0-9]+)/);

  if (!match) {
    throw new Error(`no verification link in: ${body}`);
  }

  return match[1];
}

const CREDENTIALS = {
  email: 'Tshilidzi@Example.com',
  password: 'a-sufficiently-long-password',
  displayName: 'Tshilidzi',
};

/**
 * The whole `Set-Cookie` line for `sc_rt`, attributes included.
 *
 * @param res A response, or the stand-in `registerUser` builds for one.
 */
function refreshCookieHeader(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const found = (raw ?? []).find((cookie) => cookie.startsWith('sc_rt='));

  if (!found) {
    throw new Error('no sc_rt cookie on the response');
  }

  return found;
}

/** Just the `name=value` pair, for sending back as a `Cookie` header. */
function refreshCookie(res: { headers: Record<string, unknown> }): string {
  return refreshCookieHeader(res).split(';')[0];
}

/**
 * Create an account, the way `POST /auth/register` used to.
 *
 * That route is commented out (see `routes/auth.route.ts`), so this reaches
 * the service and dresses the result up as the response the route sent back.
 * Keeping the shape is the point: the forty-odd tests below that only need an
 * account to work with read exactly as they did, and the one thing left that
 * can create a user out of nothing lives here, in a test file.
 *
 * The verification mail is sent too, because the tests that follow count the
 * messages and read the link out of the last one.
 *
 * The context is empty, so `assertRegistrationAllowed` waves every call
 * through: it keys on the client IP, and there is no request here to have one.
 * That is what it did for direct service callers before as well.
 */
async function registerUser(overrides: Partial<typeof CREDENTIALS> = {}) {
  const result = await authService.register(
    registerSchema.parse({ ...CREDENTIALS, ...overrides }),
    {},
  );

  await sendVerificationLink(result.user);

  return {
    body: {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: result.user,
    },
    headers: { 'set-cookie': [`sc_rt=${result.refresh.raw}`] },
  };
}

describe.skipIf(!reachable)('auth routes', () => {
  beforeAll(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
  });

  afterEach(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
    sent.length = 0;
  });

  afterAll(async () => {
    await closeDatabase();
  });

  /**
   * The route is commented out in `routes/auth.route.ts`, so every request in
   * here now answers 404 and the block is skipped rather than deleted. It is
   * the specification of what `POST /auth/register` does, and it is what
   * should be run against the route on the day it is mounted again.
   *
   * These call supertest directly rather than `registerUser`, which no longer
   * goes anywhere near the route: the subject here is the endpoint, not the
   * service under it.
   */
  describe.skip('POST /auth/register', () => {
    /** As `registerUser` was when it still went over HTTP. */
    const post = (overrides: Partial<typeof CREDENTIALS> = {}) =>
      request(server)
        .post(`${PREFIX}/auth/register`)
        .send({ ...CREDENTIALS, ...overrides });

    it('creates a user and returns tokens', async () => {
      const res = await post();

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('user');
      expect(res.body.user.email).toBe('tshilidzi@example.com');
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.accessToken.split('.')).toHaveLength(3);
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('sets an HttpOnly, SameSite, path-scoped refresh cookie', async () => {
      const res = await post();
      const cookie = (res.headers['set-cookie'] as unknown as string[])[0];

      expect(cookie.toLowerCase()).toContain('httponly');
      expect(cookie.toLowerCase()).toContain('samesite=lax');
      expect(cookie).toContain('Path=/api/auth');
    });

    it('never puts the refresh token in the body', async () => {
      const res = await post();

      expect(JSON.stringify(res.body)).not.toContain('sc_rt');
      expect(res.body).not.toHaveProperty('refreshToken');
      expect(res.body).not.toHaveProperty('refresh');
    });

    it('ignores an attempt to self-assign a privileged role', async () => {
      const res = await request(server)
        .post(`${PREFIX}/auth/register`)
        .send({ ...CREDENTIALS, role: 'admin' });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('user');
    });

    it('refuses an address that already has an account', async () => {
      await post();
      const res = await post();

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('treats email addresses case insensitively', async () => {
      await post({ email: 'SomeOne@example.com' });
      const res = await post({ email: 'someone@EXAMPLE.COM' });

      // Not a second account. `users_email_key` indexes lower(email), and the
      // schema lower-cases before the insert ever reaches it.
      expect(res.status).toBe(409);
    });

    it('rejects a short password with field level detail', async () => {
      const res = await post({ password: 'short' });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.password).toBeDefined();
    });

    it('rate limits registration per IP after 5 attempts', async () => {
      // trust proxy is 1, so X-Forwarded-For controls req.ip. A dedicated
      // address keeps this test from throttling the others.
      const ip = '198.51.100.7';

      for (let i = 0; i < 5; i += 1) {
        const res = await request(server)
          .post(`${PREFIX}/auth/register`)
          .set('X-Forwarded-For', ip)
          .send({ ...CREDENTIALS, email: `bulk${i}@example.com` });

        expect(res.status).toBe(201);
      }

      const blocked = await request(server)
        .post(`${PREFIX}/auth/register`)
        .set('X-Forwarded-For', ip)
        .send({ ...CREDENTIALS, email: 'bulk5@example.com' });

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBe('3600');
    });

    it('does not let register attempts trip the login lockout', async () => {
      const ip = '198.51.100.8';

      // Five conflicts: the same address every time. These are register
      // failures for this identifier, not login failures.
      await request(server)
        .post(`${PREFIX}/auth/register`)
        .set('X-Forwarded-For', ip)
        .send(CREDENTIALS);

      for (let i = 0; i < 4; i += 1) {
        await request(server)
          .post(`${PREFIX}/auth/register`)
          .set('X-Forwarded-For', ip)
          .send(CREDENTIALS);
      }

      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .set('X-Forwarded-For', ip)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      expect(res.status).toBe(200);
    });
  });

  /** The door is shut. Nothing below is allowed to quietly reopen it. */
  describe('registration is closed', () => {
    it('has no register route at all', async () => {
      const res = await request(server)
        .post(`${PREFIX}/auth/register`)
        .send(CREDENTIALS);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('email verification', () => {
    it('creates the account unverified and mails a link', async () => {
      const res = await registerUser();

      expect(res.body.user.emailVerifiedAt).toBeNull();
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe('tshilidzi@example.com');
      expect(sent[0].body).toContain('/verify-email/confirm?token=');
    });

    it('verifies the account when the link is redeemed', async () => {
      const registered = await registerUser();

      const res = await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token: lastVerificationToken() });

      expect(res.status).toBe(200);

      // Read it back through refresh rather than trusting the 200: refresh
      // re-reads the user, which is exactly how the web app finds out.
      const refreshed = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', refreshCookie(registered));

      expect(refreshed.body.user.emailVerifiedAt).not.toBeNull();
    });

    it('does not need a session, because the link opens in the mail client', async () => {
      await registerUser();

      // No cookie, no bearer token, still works.
      const res = await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token: lastVerificationToken() });

      expect(res.status).toBe(200);
    });

    it('refuses a token that has already been spent', async () => {
      await registerUser();
      const token = lastVerificationToken();

      expect(
        (await request(server).post(`${PREFIX}/auth/verify-email`).send({ token }))
          .status,
      ).toBe(200);

      const second = await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token });

      expect(second.status).toBe(400);
      expect(second.body.error.message).toBe(
        'That verification link is invalid or has expired',
      );
    });

    it('refuses an unknown token with the same message', async () => {
      const res = await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token: 'a'.repeat(64) });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(
        'That verification link is invalid or has expired',
      );
    });

    it('refuses an expired token', async () => {
      await registerUser();
      const token = lastVerificationToken();

      // Both columns move: `chk_email_verification_expiry` requires
      // expires_at > created_at, so backdating only the expiry is rejected by
      // the database before the test can get anywhere near the route.
      await db.execute(sql`
        update email_verification_token
           set created_at = now() - interval '2 days',
               expires_at = now() - interval '1 day'
      `);

      const res = await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token });

      expect(res.status).toBe(400);
    });

    it('sends another link on request, leaving the first one usable', async () => {
      const registered = await registerUser();
      const first = lastVerificationToken();

      const resend = await request(server)
        .post(`${PREFIX}/auth/verify-email/resend`)
        .set('Authorization', `Bearer ${registered.body.accessToken}`);

      expect(resend.status).toBe(202);
      expect(sent).toHaveLength(2);

      // The first link still works. Invalidating it would break the mail that
      // is most likely to be arriving at exactly this moment.
      expect(first).not.toBe(lastVerificationToken());
      expect(
        (
          await request(server)
            .post(`${PREFIX}/auth/verify-email`)
            .send({ token: first })
        ).status,
      ).toBe(200);
    });

    it('needs a session to resend', async () => {
      const res = await request(server).post(`${PREFIX}/auth/verify-email/resend`);

      expect(res.status).toBe(401);
    });

    it('throttles resends, so the button cannot be used to flood an inbox', async () => {
      const registered = await registerUser();
      const bearer = `Bearer ${registered.body.accessToken}`;

      // Registration already sent one, so two more reach the ceiling of three.
      for (let i = 0; i < 2; i += 1) {
        const ok = await request(server)
          .post(`${PREFIX}/auth/verify-email/resend`)
          .set('Authorization', bearer);
        expect(ok.status).toBe(202);
      }

      const blocked = await request(server)
        .post(`${PREFIX}/auth/verify-email/resend`)
        .set('Authorization', bearer);

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(sent).toHaveLength(3);
    });

    it('says nothing different once the address is already verified', async () => {
      const registered = await registerUser();
      await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token: lastVerificationToken() });

      const resend = await request(server)
        .post(`${PREFIX}/auth/verify-email/resend`)
        .set('Authorization', `Bearer ${registered.body.accessToken}`);

      // Same 202 as an unverified account would get, and no mail sent.
      expect(resend.status).toBe(202);
      expect(sent).toHaveLength(1);
    });
  });

  /**
   * The gate itself. `requireVerified` reads the `ver` claim rather than the
   * users table, so what matters is that a token minted before confirmation
   * says so, and that the next one minted after it does not.
   */
  describe('the verification gate', () => {
    const PRIVATE = `${PREFIX}/profile/me`;

    it('turns an unconfirmed account away from a private endpoint', async () => {
      const registered = await registerUser();

      const res = await request(server)
        .get(PRIVATE)
        .set('Authorization', `Bearer ${registered.body.accessToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('lets them through as soon as the link is redeemed', async () => {
      const registered = await registerUser();

      await request(server)
        .post(`${PREFIX}/auth/verify-email`)
        .send({ token: lastVerificationToken() });

      // The token in hand was signed while the address was unconfirmed and
      // still says so. `requireAuth` reads the row, so it no longer matters.
      const res = await request(server)
        .get(PRIVATE)
        .set('Authorization', `Bearer ${registered.body.accessToken}`);

      expect(res.status).toBe(200);
    });

    it('still lets an unconfirmed account read its own profile and ask for another link', async () => {
      // Both have to stay open. `/auth/me` is how a client learns it needs to
      // verify, and the resend is the only way out of that state.
      const registered = await registerUser();
      const bearer = `Bearer ${registered.body.accessToken}`;

      const me = await request(server)
        .get(`${PREFIX}/auth/me`)
        .set('Authorization', bearer);
      expect(me.status).toBe(200);
      expect(me.body.emailVerifiedAt).toBeNull();

      const resend = await request(server)
        .post(`${PREFIX}/auth/verify-email/resend`)
        .set('Authorization', bearer);

      expect(resend.status).toBe(202);
    });
  });

  describe('POST /auth/login', () => {
    it('signs in and stamps last_login_at', async () => {
      await registerUser();
      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      expect(res.status).toBe(200);
      expect(res.body.user.lastLoginAt).not.toBeNull();
    });

    it('accepts any casing of the email address', async () => {
      await registerUser();
      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: 'TSHILIDZI@EXAMPLE.COM', password: CREDENTIALS.password });

      expect(res.status).toBe(200);
    });

    it('writes a persistent cookie by default and a session cookie when asked', async () => {
      await registerUser();

      const remembered = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      const forgotten = await request(server).post(`${PREFIX}/auth/login`).send({
        email: CREDENTIALS.email,
        password: CREDENTIALS.password,
        rememberMe: false,
      });

      // A session cookie is one with neither Max-Age nor Expires: the browser
      // drops it when it closes. That is the whole mechanism behind clearing
      // "Stay logged in for 30 days".
      expect(refreshCookieHeader(remembered).toLowerCase()).toContain('max-age=');
      expect(refreshCookieHeader(forgotten).toLowerCase()).not.toContain('max-age=');
      expect(refreshCookieHeader(forgotten).toLowerCase()).not.toContain('expires=');
    });

    it('keeps a session cookie session-scoped across a refresh', async () => {
      await registerUser();
      const login = await request(server).post(`${PREFIX}/auth/login`).send({
        email: CREDENTIALS.email,
        password: CREDENTIALS.password,
        rememberMe: false,
      });

      const refreshed = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', refreshCookie(login));

      expect(refreshed.status).toBe(200);
      // Rotation reads the choice back out of the presented token's `per`
      // claim. Without that it would silently upgrade the visitor to a
      // 30-day cookie on their first refresh.
      expect(refreshCookieHeader(refreshed).toLowerCase()).not.toContain('max-age=');
    });

    it('returns an identical body for unknown user and wrong password', async () => {
      await registerUser();

      const wrongPassword = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: 'not-the-password' });

      const unknownUser = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: 'nobody@example.com', password: 'not-the-password' });

      expect(wrongPassword.status).toBe(401);
      expect(unknownUser.status).toBe(401);
      expect(wrongPassword.body.error.code).toBe(unknownUser.body.error.code);
      expect(wrongPassword.body.error.message).toBe(unknownUser.body.error.message);
    });

    it('refuses a disabled account with the same generic message', async () => {
      await registerUser();
      await db.execute(sql`update users set disabled_at = now()`);

      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });

    it('records the real reason even though the client is not told it', async () => {
      await registerUser();
      await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: 'ghost@example.com', password: 'whatever-long-enough' });

      const rows = await db
        .select()
        .from(authLoginAttempt)
        .where(eq(authLoginAttempt.wasSuccessful, false));

      expect(rows).toHaveLength(1);
      expect(rows[0].failureReason).toBe('unknown_user');
      expect(rows[0].emailAttempted).toBe('ghost@example.com');
    });

    it('rate limits after 5 failures and sets Retry-After', async () => {
      await registerUser();

      for (let i = 0; i < 5; i += 1) {
        await request(server)
          .post(`${PREFIX}/auth/login`)
          .send({ email: CREDENTIALS.email, password: 'wrong-password-here' });
      }

      // Correct credentials, but the window is already spent.
      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(res.headers['retry-after']).toBe('900');
    });

    it('clears the failure count on a successful login', async () => {
      await registerUser();

      const fail = () =>
        request(server)
          .post(`${PREFIX}/auth/login`)
          .send({ email: CREDENTIALS.email, password: 'wrong-password-here' });

      const succeed = () =>
        request(server)
          .post(`${PREFIX}/auth/login`)
          .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      for (let i = 0; i < 4; i += 1) {
        await fail();
      }

      expect((await succeed()).status).toBe(200);

      for (let i = 0; i < 4; i += 1) {
        await fail();
      }

      // Eight failures total, but only four since the success. If the window
      // ignored the success this would be a 429.
      expect((await succeed()).status).toBe(200);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the token and links the chain', async () => {
      const registered = await registerUser();
      const first = refreshCookie(registered);

      const res = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', first);

      expect(res.status).toBe(200);
      expect(refreshCookie(res)).not.toBe(first);

      const rows = await db.select().from(refreshTokens);
      const old = rows.find((row) => row.revokedAt !== null);
      const fresh = rows.find((row) => row.revokedAt === null);

      expect(rows).toHaveLength(2);
      expect(old?.replacedById).toBe(fresh?.id);
    });

    it('401s with no cookie', async () => {
      const res = await request(server).post(`${PREFIX}/auth/refresh`);

      expect(res.status).toBe(401);
    });

    it('401s on a forged signature', async () => {
      const registered = await registerUser();
      const tampered = `${refreshCookie(registered).slice(0, -4)}AAAA`;

      const res = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', tampered);

      expect(res.status).toBe(401);
    });

    it('detects reuse and revokes the whole chain', async () => {
      const registered = await registerUser();
      const stolen = refreshCookie(registered);

      const rotated = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', stolen);
      expect(rotated.status).toBe(200);
      const current = refreshCookie(rotated);

      // The thief replays the token that was already rotated away.
      const replay = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', stolen);
      expect(replay.status).toBe(401);

      // The victim's still-current token must be dead too.
      const victim = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', current);
      expect(victim.status).toBe(401);

      const live = await db
        .select()
        .from(refreshTokens)
        .where(sql`${refreshTokens.revokedAt} is null`);
      expect(live).toHaveLength(0);

      const audit = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'refresh_token.reuse_detected'));

      // Two, not one. The thief's replay is the first. The victim's own next
      // request is the second, because once the chain is cut their token is
      // revoked as well and the server cannot tell the two apart. That is the
      // intended cost of cutting the chain.
      expect(audit).toHaveLength(2);
      expect(audit[0].entityType).toBe('refresh_tokens');
      expect(audit.every((row) => row.actorUserId !== null)).toBe(true);
    });

    it('refuses a disabled account and kills its tokens', async () => {
      const registered = await registerUser();
      const cookie = refreshCookie(registered);
      await db.execute(sql`update users set disabled_at = now()`);

      const res = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', cookie);
      expect(res.status).toBe(401);

      const live = await db
        .select()
        .from(refreshTokens)
        .where(sql`${refreshTokens.revokedAt} is null`);
      expect(live).toHaveLength(0);
    });
  });

  describe('GET /auth/me', () => {
    it('returns the caller with a valid bearer token', async () => {
      const registered = await registerUser();
      const res = await request(server)
        .get(`${PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${registered.body.accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.email).toBe('tshilidzi@example.com');
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it.each([
      ['no header', undefined],
      ['wrong scheme', 'Basic abc'],
      ['garbage token', 'Bearer not-a-jwt'],
    ])('401s on %s', async (_label, header) => {
      const pending = request(server).get(`${PREFIX}/auth/me`);

      if (header) {
        pending.set('Authorization', header);
      }

      const res = await pending;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('rejects a token signed with the refresh secret', async () => {
      // The two secrets must not be interchangeable. A refresh token that
      // verified as an access token would defeat the whole split.
      const registered = await registerUser();
      const refresh = refreshCookie(registered).replace('sc_rt=', '');

      const res = await request(server)
        .get(`${PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${refresh}`);

      expect(res.status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the token and clears the cookie', async () => {
      const registered = await registerUser();
      const cookie = refreshCookie(registered);

      const res = await request(server)
        .post(`${PREFIX}/auth/logout`)
        .set('Cookie', cookie);
      expect(res.status).toBe(204);

      const retry = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', cookie);
      expect(retry.status).toBe(401);
    });

    it('is idempotent with no cookie at all', async () => {
      const res = await request(server).post(`${PREFIX}/auth/logout`);

      expect(res.status).toBe(204);
    });

    it('revokes every session when allDevices is set', async () => {
      const first = await registerUser();
      const second = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

      await request(server)
        .post(`${PREFIX}/auth/logout`)
        .set('Cookie', refreshCookie(first))
        .send({ allDevices: true });

      const retry = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', refreshCookie(second));

      expect(retry.status).toBe(401);
    });
  });
});
