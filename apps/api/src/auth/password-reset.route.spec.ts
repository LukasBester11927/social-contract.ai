import type { UserRole } from '@social-contracts/shared/api-types';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { setCaptchaVerifier } from '../captcha/captcha';
import { closeTestServer, testServer } from '../test-server';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { passwordResetToken } from '../db/schema/password-reset-token';
import { refreshTokens } from '../db/schema/refresh-tokens';
import { users } from '../db/schema/users';
import { setMailer, type MailMessage } from '../mail/mailer';
import { passwordHasher } from './password';
import {
  RESET_REQUEST_LIMIT,
  requestPasswordReset,
  sendAdminPasswordReset,
} from './password-reset.service';
import { hashToken, issueRefreshToken, signAccessToken } from './tokens.service';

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
const OLD_PASSWORD = 'a-sufficiently-long-password';
const NEW_PASSWORD = 'an-entirely-different-password';

/** Everything the code tried to send, newest last. */
const sent: MailMessage[] = [];

setMailer({
  async send(message) {
    sent.push(message);
  },
});

/** Pull the token out of the link in the most recent message. */
function lastResetToken(): string {
  const body = sent.at(-1)?.body ?? '';
  const match = body.match(/reset-password\?token=([a-f0-9]{64})/);

  if (!match) {
    throw new Error(`no reset link in: ${body}`);
  }

  return match[1];
}

/** Keeps every account this file makes on a distinct address. */
let seq = 0;

async function makeUser(
  role: UserRole = 'user',
  overrides: Partial<typeof users.$inferInsert> = {},
) {
  const email = `${role}-${(seq += 1)}@example.com`;

  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await passwordHasher.hash(OLD_PASSWORD),
      displayName: 'Thandi Nkosi',
      role,
      emailVerifiedAt: new Date(),
      ...overrides,
    })
    .returning();

  return { ...row, header: `Bearer ${await signAccessToken(row)}` };
}

function login(email: string, password: string) {
  return request(server).post(`${PREFIX}/auth/login`).send({ email, password });
}

function reset(token: string, newPassword = NEW_PASSWORD) {
  return request(server)
    .post(`${PREFIX}/auth/reset-password`)
    .send({ token, newPassword });
}

describe.skipIf(!reachable)('password reset', () => {
  const truncate = () =>
    db.execute(
      sql`truncate table users, password_reset_token, auth_login_attempt, audit_log cascade`,
    );

  beforeAll(truncate);

  afterEach(async () => {
    await truncate();
    sent.length = 0;
    setCaptchaVerifier(undefined);
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('POST /auth/forgot-password', () => {
    it('answers 202 and mails a link to an address with an account', async () => {
      const user = await makeUser();

      const res = await request(server)
        .post(`${PREFIX}/auth/forgot-password`)
        // Typed the way people type it: the lookup must not care.
        .send({ email: ` ${user.email.toUpperCase()} ` });

      expect(res.status).toBe(202);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].to).toBe(user.email);
      expect(sent[0].body).toContain('We received a request');
    });

    it('answers 202 for an address with no account, and sends nothing', async () => {
      const res = await request(server)
        .post(`${PREFIX}/auth/forgot-password`)
        .send({ email: 'nobody@example.com' });

      expect(res.status).toBe(202);
      expect(res.text).toBe('');
      expect(await requestPasswordReset('nobody@example.com')).toBe(false);
      expect(sent).toHaveLength(0);
    });

    it('sends nothing when the captcha does not pass', async () => {
      const user = await makeUser();
      setCaptchaVerifier({ verify: async () => false });

      const res = await request(server)
        .post(`${PREFIX}/auth/forgot-password`)
        .send({ email: user.email, captchaToken: 'refused' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
      expect(await db.select().from(passwordResetToken)).toEqual([]);
      expect(sent).toHaveLength(0);
    });

    it('refuses something that is not an address', async () => {
      const res = await request(server)
        .post(`${PREFIX}/auth/forgot-password`)
        .send({ email: 'not-an-address' });

      expect(res.status).toBe(422);
    });

    it('sends nothing to a suspended account', async () => {
      const user = await makeUser('user', { disabledAt: new Date() });

      expect(await requestPasswordReset(user.email)).toBe(false);
      expect(sent).toHaveLength(0);
    });

    it('stops sending once the hourly limit is reached, without saying so', async () => {
      const user = await makeUser();

      for (let i = 0; i < RESET_REQUEST_LIMIT; i += 1) {
        expect(await requestPasswordReset(user.email)).toBe(true);
      }

      expect(await requestPasswordReset(user.email)).toBe(false);
      expect(sent).toHaveLength(RESET_REQUEST_LIMIT);
    });
  });

  describe('POST /auth/reset-password', () => {
    it('sets the new password and retires the old one', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);

      const res = await reset(lastResetToken());

      expect(res.status).toBe(204);
      expect((await login(user.email, OLD_PASSWORD)).status).toBe(401);
      expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
    });

    it('revokes every session the account had', async () => {
      const user = await makeUser();
      await db.transaction((tx) => issueRefreshToken(tx, user.id, {}));
      await requestPasswordReset(user.email);

      await reset(lastResetToken());

      const live = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.userId, user.id));

      expect(live).toHaveLength(1);
      expect(live[0].revokedAt).not.toBeNull();
    });

    it('works once, and spends every other outstanding link with it', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);
      const first = lastResetToken();
      await requestPasswordReset(user.email);
      const second = lastResetToken();

      expect((await reset(second)).status).toBe(204);
      expect((await reset(second, 'yet-another-long-password')).status).toBe(400);
      expect((await reset(first, 'yet-another-long-password')).status).toBe(400);
      expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
    });

    it('refuses an expired link', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);
      const token = lastResetToken();

      // Back-dated rather than waited for. Both columns move, so the row
      // still satisfies `chk_password_reset_expiry`.
      await db
        .update(passwordResetToken)
        .set({
          createdAt: sql`now() - interval '2 hours'`,
          expiresAt: sql`now() - interval '1 hour'`,
        })
        .where(eq(passwordResetToken.tokenHash, hashToken(token)));

      const res = await reset(token);

      expect(res.status).toBe(400);
      expect((await login(user.email, OLD_PASSWORD)).status).toBe(200);
    });

    it('refuses a link for an account suspended after it was sent', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);
      await db
        .update(users)
        .set({ disabledAt: new Date() })
        .where(eq(users.id, user.id));

      expect((await reset(lastResetToken())).status).toBe(400);
    });

    it('confirms an address that had not been verified', async () => {
      const user = await makeUser('user', { emailVerifiedAt: null });
      await requestPasswordReset(user.email);

      await reset(lastResetToken());

      const [row] = await db.select().from(users).where(eq(users.id, user.id));
      expect(row.emailVerifiedAt).not.toBeNull();
    });

    it('turns a mangled token or a short password away before looking anything up', async () => {
      expect((await reset('not-a-token')).status).toBe(422);
      expect((await reset('a'.repeat(64), 'short')).status).toBe(422);
    });

    // The route is anonymous with no captcha, so a refusal has to be cheap:
    // an Argon2 run per made-up token was a way to pin the CPU from outside.
    it('spends no hash on a link that matches nothing', async () => {
      const hash = vi.spyOn(passwordHasher, 'hash');

      const res = await reset('b'.repeat(64));

      expect(res.status).toBe(400);
      expect(hash).not.toHaveBeenCalled();
      hash.mockRestore();
    });

    it('spends no hash on a link that has already been used', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);
      const token = lastResetToken();
      expect((await reset(token)).status).toBe(204);

      const hash = vi.spyOn(passwordHasher, 'hash');

      expect((await reset(token, 'yet-another-long-password')).status).toBe(400);
      expect(hash).not.toHaveBeenCalled();
      hash.mockRestore();
    });

    it('writes an audit row', async () => {
      const user = await makeUser();
      await requestPasswordReset(user.email);

      await reset(lastResetToken());

      const rows = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'password_reset.complete'));

      expect(rows).toHaveLength(1);
      expect(rows[0].actorUserId).toBe(user.id);
    });
  });

  describe('POST /admin/users/:id/password-reset', () => {
    const path = (id: string) => `${PREFIX}/admin/users/${id}/password-reset`;

    it('refuses an anonymous caller', async () => {
      const user = await makeUser();

      expect((await request(server).post(path(user.id))).status).toBe(401);
      expect(sent).toHaveLength(0);
    });

    it('refuses an ordinary user', async () => {
      const caller = await makeUser();
      const target = await makeUser();

      const res = await request(server)
        .post(path(target.id))
        .set('Authorization', caller.header);

      expect(res.status).toBe(403);
      expect(sent).toHaveLength(0);
    });

    it('mails the account holder a link and leaves their password alone', async () => {
      const admin = await makeUser('admin');
      const target = await makeUser();

      const res = await request(server)
        .post(path(target.id))
        .set('Authorization', admin.header);

      expect(res.status).toBe(202);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe(target.email);
      expect(sent[0].body).toContain('An administrator has asked');
      expect((await login(target.email, OLD_PASSWORD)).status).toBe(200);

      // And the link it sent is a real one.
      expect((await reset(lastResetToken())).status).toBe(204);
    });

    it('records who sent it', async () => {
      const admin = await makeUser('admin');
      const target = await makeUser();

      await sendAdminPasswordReset(target.id, admin.id);

      const [row] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'password_reset.send'));

      expect(row.actorUserId).toBe(admin.id);
      expect(row.afterData).toMatchObject({ userId: target.id });
    });

    it('is not held to the self-service limit', async () => {
      const admin = await makeUser('admin');
      const target = await makeUser();

      for (let i = 0; i < RESET_REQUEST_LIMIT; i += 1) {
        await requestPasswordReset(target.email);
      }

      const res = await request(server)
        .post(path(target.id))
        .set('Authorization', admin.header);

      expect(res.status).toBe(202);
      expect(sent).toHaveLength(RESET_REQUEST_LIMIT + 1);
    });

    it('refuses a suspended account', async () => {
      const admin = await makeUser('admin');
      const target = await makeUser('user', { disabledAt: new Date() });

      const res = await request(server)
        .post(path(target.id))
        .set('Authorization', admin.header);

      expect(res.status).toBe(409);
      expect(sent).toHaveLength(0);
    });

    it('answers 404 for an id with no account', async () => {
      const admin = await makeUser('admin');

      const res = await request(server)
        .post(path('00000000-0000-4000-8000-000000000000'))
        .set('Authorization', admin.header);

      expect(res.status).toBe(404);
    });
  });
});
