import type { UserRole } from '@social-contracts/shared/api-types';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { userInvitation } from '../db/schema/user-invitation';
import { users } from '../db/schema/users';
import { setMailer, type MailMessage } from '../mail/mailer';
import { passwordHasher } from './password';
import { signAccessToken } from './tokens.service';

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
const INVITEE = 'nomsa@example.com';

/** Everything the code tried to send, newest last. */
const sent: MailMessage[] = [];

setMailer({
  async send(message) {
    sent.push(message);
  },
});

/** Pull the token out of the link in the most recent message. */
function lastInvitationToken(): string {
  const body = sent.at(-1)?.body ?? '';
  const match = body.match(/invitations\/([a-f0-9]{64})/);

  if (!match) {
    throw new Error(`no invitation link in: ${body}`);
  }

  return match[1];
}

/** Keeps every account this file makes on a distinct address. */
let seq = 0;

/**
 * Put a user straight into the table and hand back a token for them.
 *
 * The invitation routes are the subject here, so the caller's account is
 * set-up rather than something to exercise: registering would only ever
 * produce a user, which is the one role that cannot make this call.
 */
async function signIn(role: UserRole) {
  const email = `${role}-${(seq += 1)}@example.com`;

  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await passwordHasher.hash('a-sufficiently-long-password'),
      displayName: 'Thandi Nkosi',
      role,
      emailVerifiedAt: new Date(),
    })
    .returning();

  return { id: row.id, email, header: `Bearer ${await signAccessToken(row)}` };
}

async function invite(body: Record<string, unknown> = { email: INVITEE }) {
  const admin = await signIn('admin');

  return request(server)
    .post(`${PREFIX}/admin/invitations`)
    .set('Authorization', admin.header)
    .send(body);
}

describe.skipIf(!reachable)('invitations', () => {
  beforeAll(async () => {
    await db.execute(sql`truncate table users, user_invitation, audit_log cascade`);
  });

  afterEach(async () => {
    await db.execute(sql`truncate table users, user_invitation, audit_log cascade`);
    sent.length = 0;
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('POST /admin/invitations', () => {
    it('refuses an anonymous caller', async () => {
      const res = await request(server)
        .post(`${PREFIX}/admin/invitations`)
        .send({ email: INVITEE });

      expect(res.status).toBe(401);
      expect(sent).toHaveLength(0);
    });

    it('refuses an ordinary user, who may not hand out accounts', async () => {
      const reader = await signIn('user');

      const res = await request(server)
        .post(`${PREFIX}/admin/invitations`)
        .set('Authorization', reader.header)
        .send({ email: INVITEE });

      expect(res.status).toBe(403);
      expect(sent).toHaveLength(0);
    });

    it('creates a user invitation and mails the link', async () => {
      const res = await invite();

      expect(res.status).toBe(201);
      expect(res.body.email).toBe(INVITEE);
      expect(res.body.role).toBe('user');
      expect(res.body.acceptedAt).toBeNull();

      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe(INVITEE);
      expect(sent[0].body).toContain('Thandi Nkosi');
    });

    it('never returns the token, in the body or anywhere else', async () => {
      const res = await invite();
      const token = lastInvitationToken();

      expect(JSON.stringify(res.body)).not.toContain(token);
      expect(res.body).not.toHaveProperty('tokenHash');
    });

    it('records who did it', async () => {
      const res = await invite();

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, res.body.id));

      expect(entry.action).toBe('invite');
      expect(entry.entityType).toBe('user_invitation');
      expect(entry.actorUserId).not.toBeNull();
    });

    it('takes a role when one is given', async () => {
      const res = await invite({ email: INVITEE, role: 'admin' });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe('admin');
    });

    it('rejects a role that is not one of the two', async () => {
      const res = await invite({ email: INVITEE, role: 'superuser' });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('refuses an address that already has an account', async () => {
      const existing = await signIn('user');
      const res = await invite({ email: existing.email });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('expires the earlier link when the same address is invited again', async () => {
      await invite({ email: INVITEE, role: 'admin' });
      const stale = lastInvitationToken();

      await invite({ email: INVITEE, role: 'user' });
      const fresh = lastInvitationToken();

      // The point of superseding: the admin role handed out first must not
      // still be claimable from an inbox after the invitation is walked back.
      const staleRes = await request(server).get(`${PREFIX}/auth/invitations/${stale}`);
      expect(staleRes.status).toBe(400);

      const freshRes = await request(server).get(`${PREFIX}/auth/invitations/${fresh}`);
      expect(freshRes.status).toBe(200);
      expect(freshRes.body.role).toBe('user');
    });
  });

  describe('GET /auth/invitations/:token', () => {
    it('describes the invitation without spending it', async () => {
      await invite({ email: INVITEE, role: 'admin' });
      const token = lastInvitationToken();

      const res = await request(server).get(`${PREFIX}/auth/invitations/${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        email: INVITEE,
        role: 'admin',
        invitedBy: 'Thandi Nkosi',
      });
      expect(res.headers['cache-control']).toBe('no-store');

      const [row] = await db.select().from(userInvitation);
      expect(row.acceptedAt).toBeNull();
    });

    it('turns away a token of the wrong shape before it costs a query', async () => {
      const res = await request(server).get(`${PREFIX}/auth/invitations/not-a-token`);

      expect(res.status).toBe(422);
    });

    it('turns away a well-formed token that matches nothing', async () => {
      const res = await request(server).get(
        `${PREFIX}/auth/invitations/${'a'.repeat(64)}`,
      );

      expect(res.status).toBe(400);
    });
  });

  describe('POST /auth/invitations/:token/accept', () => {
    async function accept(token: string, body: Record<string, unknown> = {}) {
      return request(server)
        .post(`${PREFIX}/auth/invitations/${token}/accept`)
        .send({ password: 'a-sufficiently-long-password', ...body });
    }

    it('creates the account with the invited role and signs the invitee in', async () => {
      await invite({ email: INVITEE, role: 'admin' });
      const res = await accept(lastInvitationToken(), { displayName: 'Nomsa' });

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        email: INVITEE,
        role: 'admin',
        displayName: 'Nomsa',
      });
      expect(res.body.accessToken.split('.')).toHaveLength(3);

      const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
      expect(cookie.toLowerCase()).toContain('httponly');
    });

    it('counts the emailed link as proof of the address', async () => {
      await invite();
      const res = await accept(lastInvitationToken());

      expect(res.body.user.emailVerifiedAt).not.toBeNull();
      // No profile yet, so the web guards send them to onboarding next.
      expect(res.body.user.onboardingCompletedAt).toBeNull();
      expect(sent).toHaveLength(1);
    });

    it('lets the new account log in with the password it just chose', async () => {
      await invite();
      await accept(lastInvitationToken(), { password: 'chosen-by-the-invitee' });

      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: INVITEE, password: 'chosen-by-the-invitee' });

      expect(res.status).toBe(200);
    });

    it('marks the invitation accepted and refuses a second attempt', async () => {
      await invite();
      const token = lastInvitationToken();

      expect((await accept(token)).status).toBe(201);

      const [row] = await db.select().from(userInvitation);
      expect(row.acceptedAt).not.toBeNull();
      expect(row.acceptedUserId).not.toBeNull();

      const second = await accept(token);
      expect(second.status).toBe(409);
      expect(await db.$count(users, eq(users.email, INVITEE))).toBe(1);
    });

    // Anonymous, so a refusal has to be cheap: hashing before the lookup let a
    // made-up token buy an Argon2 run of the server's time per request.
    it('spends no hash on a token that matches nothing', async () => {
      const hash = vi.spyOn(passwordHasher, 'hash');

      const res = await accept('c'.repeat(64));

      expect(res.status).toBe(400);
      expect(hash).not.toHaveBeenCalled();
      hash.mockRestore();
    });

    it('spends no hash on an invitation that has already been accepted', async () => {
      await invite();
      const token = lastInvitationToken();
      expect((await accept(token)).status).toBe(201);

      const hash = vi.spyOn(passwordHasher, 'hash');

      expect((await accept(token)).status).toBe(409);
      expect(hash).not.toHaveBeenCalled();
      hash.mockRestore();
    });

    it('rejects a short password before anything is written', async () => {
      await invite();
      const res = await accept(lastInvitationToken(), { password: 'short' });

      expect(res.status).toBe(422);
      expect(res.body.error.details.password).toBeDefined();
      expect(await db.$count(users, eq(users.email, INVITEE))).toBe(0);
    });

    it('refuses an expired link', async () => {
      await invite();
      const token = lastInvitationToken();

      // Both columns move. `chk_user_invitation_expiry` will not have an
      // expiry that predates the row, so backdating one without the other is
      // rejected by the database rather than by the code under test.
      await db.update(userInvitation).set({
        createdAt: sql`now() - interval '8 days'`,
        expiresAt: sql`now() - interval '1 day'`,
      });

      const res = await accept(token);

      expect(res.status).toBe(400);
      expect(await db.$count(users, eq(users.email, INVITEE))).toBe(0);
    });
  });

  describe('GET /admin/invitations', () => {
    async function list(header: string, query = '') {
      return request(server)
        .get(`${PREFIX}/admin/invitations${query}`)
        .set('Authorization', header);
    }

    it('refuses an ordinary user', async () => {
      const reader = await signIn('user');

      expect((await list(reader.header)).status).toBe(403);
    });

    it('lists a pending invitation with who sent it and no token', async () => {
      await invite({ email: INVITEE, role: 'admin' });
      const admin = await signIn('admin');

      const res = await list(admin.header);

      expect(res.status).toBe(200);
      expect(res.body.meta.totalItems).toBe(1);
      expect(res.body.items[0]).toMatchObject({
        email: INVITEE,
        role: 'admin',
        status: 'pending',
        invitedBy: 'Thandi Nkosi',
        revokedAt: null,
      });
      expect(JSON.stringify(res.body)).not.toMatch(/[a-f0-9]{64}/);
    });

    it('shows only the newest invitation for an address', async () => {
      await invite({ email: INVITEE, role: 'admin' });
      await invite({ email: INVITEE, role: 'user' });
      const admin = await signIn('admin');

      const res = await list(admin.header);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].role).toBe('user');
      expect(res.body.items[0].status).toBe('pending');
    });

    it('leaves out an accepted invitation, which is a user now', async () => {
      await invite();
      await request(server)
        .post(`${PREFIX}/auth/invitations/${lastInvitationToken()}/accept`)
        .send({ password: 'a-sufficiently-long-password' });
      const admin = await signIn('admin');

      expect((await list(admin.header)).body.items).toHaveLength(0);
    });

    it('reports an invitation past its expiry as expired', async () => {
      await invite();
      await db.update(userInvitation).set({
        createdAt: sql`now() - interval '8 days'`,
        expiresAt: sql`now() - interval '1 day'`,
      });
      const admin = await signIn('admin');

      const res = await list(admin.header);

      expect(res.body.items[0].status).toBe('expired');
    });

    it('filters on status, role and address', async () => {
      const revoked = await invite({ email: 'sipho@example.com' });
      await invite({ email: INVITEE, role: 'admin' });
      const admin = await signIn('admin');
      await request(server)
        .post(`${PREFIX}/admin/invitations/${revoked.body.id}/revoke`)
        .set('Authorization', admin.header);

      const byStatus = await list(admin.header, '?status=revoked');
      expect(byStatus.body.items.map((item: { email: string }) => item.email)).toEqual([
        'sipho@example.com',
      ]);

      const byRole = await list(admin.header, '?role=admin');
      expect(byRole.body.items.map((item: { email: string }) => item.email)).toEqual([
        INVITEE,
      ]);

      const bySearch = await list(admin.header, '?search=SIPHO');
      expect(bySearch.body.meta.totalItems).toBe(1);
    });

    it('rejects a status it does not know', async () => {
      const admin = await signIn('admin');

      expect((await list(admin.header, '?status=accepted')).status).toBe(422);
    });
  });

  describe('POST /admin/invitations/:id/resend', () => {
    async function resend(id: string) {
      const admin = await signIn('admin');

      return request(server)
        .post(`${PREFIX}/admin/invitations/${id}/resend`)
        .set('Authorization', admin.header);
    }

    it('mails a new link to the same address and kills the old one', async () => {
      const created = await invite();
      const stale = lastInvitationToken();

      const res = await resend(created.body.id);
      const fresh = lastInvitationToken();

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('pending');
      expect(sent.at(-1)?.to).toBe(INVITEE);
      expect(fresh).not.toBe(stale);

      expect(
        (await request(server).get(`${PREFIX}/auth/invitations/${stale}`)).status,
      ).toBe(400);
      expect(
        (await request(server).get(`${PREFIX}/auth/invitations/${fresh}`)).status,
      ).toBe(200);
    });

    it('renews an expired invitation for another full term', async () => {
      const created = await invite();
      await db.update(userInvitation).set({
        createdAt: sql`now() - interval '8 days'`,
        lastSentAt: sql`now() - interval '8 days'`,
        expiresAt: sql`now() - interval '1 day'`,
      });

      const res = await resend(created.body.id);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('pending');
      // Seven days by default; six is plenty to tell a renewal from a no-op.
      expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(
        Date.now() + 6 * 24 * 60 * 60 * 1000,
      );
      expect(new Date(res.body.lastSentAt).getTime()).toBeGreaterThan(
        new Date(res.body.createdAt).getTime(),
      );
    });

    it('puts a revoked invitation back', async () => {
      const created = await invite();
      const admin = await signIn('admin');
      await request(server)
        .post(`${PREFIX}/admin/invitations/${created.body.id}/revoke`)
        .set('Authorization', admin.header);

      const res = await resend(created.body.id);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('pending');
      expect(res.body.revokedAt).toBeNull();
      expect(
        (
          await request(server).get(
            `${PREFIX}/auth/invitations/${lastInvitationToken()}`,
          )
        ).status,
      ).toBe(200);
    });

    it('records who did it', async () => {
      const created = await invite();

      await resend(created.body.id);

      const rows = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'resend_invitation'));
      expect(rows).toHaveLength(1);
      expect(rows[0].entityId).toBe(created.body.id);
    });

    it('refuses an accepted invitation', async () => {
      const created = await invite();
      await request(server)
        .post(`${PREFIX}/auth/invitations/${lastInvitationToken()}/accept`)
        .send({ password: 'a-sufficiently-long-password' });
      sent.length = 0;

      const res = await resend(created.body.id);

      expect(res.status).toBe(409);
      expect(sent).toHaveLength(0);
    });

    it('refuses an invitation a newer one has replaced', async () => {
      const older = await invite({ email: INVITEE, role: 'admin' });
      await invite({ email: INVITEE, role: 'user' });
      sent.length = 0;

      const res = await resend(older.body.id);

      // Resending it would put the admin role back in an inbox it was walked
      // back from.
      expect(res.status).toBe(409);
      expect(sent).toHaveLength(0);
    });

    it('answers 404 for an id that matches nothing', async () => {
      const res = await resend('00000000-0000-4000-8000-000000000000');

      expect(res.status).toBe(404);
    });
  });

  describe('POST /admin/invitations/:id/revoke', () => {
    async function revoke(id: string) {
      const admin = await signIn('admin');

      return request(server)
        .post(`${PREFIX}/admin/invitations/${id}/revoke`)
        .set('Authorization', admin.header);
    }

    it('stops the link working and marks the invitation revoked', async () => {
      const created = await invite();
      const token = lastInvitationToken();

      const res = await revoke(created.body.id);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('revoked');
      expect(res.body.revokedAt).not.toBeNull();

      expect(
        (await request(server).get(`${PREFIX}/auth/invitations/${token}`)).status,
      ).toBe(400);
      const accepted = await request(server)
        .post(`${PREFIX}/auth/invitations/${token}/accept`)
        .send({ password: 'a-sufficiently-long-password' });
      expect(accepted.status).toBe(400);
      expect(await db.$count(users, eq(users.email, INVITEE))).toBe(0);
    });

    it('records who did it', async () => {
      const created = await invite();

      await revoke(created.body.id);

      expect(await db.$count(auditLog, eq(auditLog.action, 'revoke_invitation'))).toBe(
        1,
      );
    });

    it('refuses to revoke twice', async () => {
      const created = await invite();
      await revoke(created.body.id);

      expect((await revoke(created.body.id)).status).toBe(409);
    });

    it('refuses an expired invitation, which already works for nobody', async () => {
      const created = await invite();
      await db.update(userInvitation).set({
        createdAt: sql`now() - interval '8 days'`,
        expiresAt: sql`now() - interval '1 day'`,
      });

      expect((await revoke(created.body.id)).status).toBe(409);
    });
  });
});
