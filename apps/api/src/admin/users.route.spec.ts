import { eq, sql } from 'drizzle-orm';
import type { UserRole } from '@social-contracts/shared/api-types';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { signAccessToken } from '../auth/tokens.service';
import { passwordHasher } from '../auth/password';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { country } from '../db/schema/country';
import { municipality } from '../db/schema/municipality';
import { municipalityType } from '../db/schema/municipality-type';
import { province } from '../db/schema/province';
import { refreshTokens } from '../db/schema/refresh-tokens';
import { userMunicipalityAccess } from '../db/schema/user-municipality-access';
import { users } from '../db/schema/users';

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
const PASSWORD = 'a-sufficiently-long-password';

/** Keeps every account this file makes on a distinct address. */
let seq = 0;

async function makeUser(
  role: UserRole,
  overrides: Partial<typeof users.$inferInsert> = {},
) {
  const email = `${role}-${(seq += 1)}@example.com`;

  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await passwordHasher.hash(PASSWORD),
      displayName: 'Thandi Nkosi',
      role,
      emailVerifiedAt: new Date(),
      ...overrides,
    })
    .returning();

  return { ...row, header: `Bearer ${await signAccessToken(row)}` };
}

/** An admin caller, for the many tests that only need the gate satisfied. */
async function admin() {
  return makeUser('admin');
}

/**
 * Two municipalities to assign, rebuilt before every test that needs them.
 *
 * Per test rather than once, because `truncate users ... cascade` reaches
 * `municipality`: `media_asset.uploaded_by_user_id` references `users` and
 * `municipality.logo_asset_id` references `media_asset`, so the register goes
 * with each test's accounts whether or not anything uploaded anything. The
 * grants against it go too, which is what the assignment tests want anyway.
 *
 * Cleared first, because the cascade above stops at `municipality`: the
 * country, the province and the type survive it and would collide with this
 * on their unique codes the second time round.
 */
async function seedRegister() {
  await db.execute(
    sql`truncate table municipality, province, country, municipality_type cascade`,
  );

  const [za] = await db
    .insert(country)
    .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
    .returning({ id: country.id });

  const [wc] = await db
    .insert(province)
    .values({
      countryId: za.id,
      code: 'ZA-WC',
      abbreviation: 'WC',
      name: 'Western Cape (test)',
      slug: 'western-cape-test',
    })
    .returning({ id: province.id });

  const [local] = await db
    .insert(municipalityType)
    .values({
      code: 'local-test',
      name: 'Local (test)',
      shortLabel: 'Local',
      categoryLetter: 'B',
    })
    .returning({ id: municipalityType.id });

  await db.insert(municipality).values(
    ['ZZ1', 'ZZ2'].map((code) => ({
      demarcationCode: code,
      name: `${code} Test Municipality`,
      slug: `${code.toLowerCase()}-test`,
      provinceId: wc.id,
      municipalityTypeId: local.id,
      isPublished: true,
    })),
  );
}

describe.skipIf(!reachable)('admin user management', () => {
  beforeAll(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
    await db.execute(
      sql`truncate table municipality, province, country, municipality_type cascade`,
    );
  });

  afterEach(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
  });

  afterAll(async () => {
    await db.execute(
      sql`truncate table municipality, province, country, municipality_type cascade`,
    );
    await closeDatabase();
  });

  describe('GET /admin/users', () => {
    it('refuses an anonymous caller', async () => {
      const res = await request(server).get(`${PREFIX}/admin/users`);

      expect(res.status).toBe(401);
    });

    it('refuses an ordinary user', async () => {
      const reader = await makeUser('user');

      const res = await request(server)
        .get(`${PREFIX}/admin/users`)
        .set('Authorization', reader.header);

      expect(res.status).toBe(403);
    });

    it('lists every account, newest first, with paging metadata', async () => {
      const caller = await admin();
      await makeUser('user');

      const res = await request(server)
        .get(`${PREFIX}/admin/users`)
        .set('Authorization', caller.header);

      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.items).toHaveLength(2);
      expect(res.body.items[0].role).toBe('user');
      expect(res.body.meta).toEqual({
        page: 1,
        pageSize: 25,
        totalItems: 2,
        totalPages: 1,
      });
    });

    it('never puts a password hash in the response', async () => {
      const caller = await admin();

      const res = await request(server)
        .get(`${PREFIX}/admin/users`)
        .set('Authorization', caller.header);

      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
      expect(JSON.stringify(res.body)).not.toContain('$argon2');
    });

    it('filters by role', async () => {
      const caller = await admin();
      await makeUser('user');
      await makeUser('user');

      const res = await request(server)
        .get(`${PREFIX}/admin/users?role=admin`)
        .set('Authorization', caller.header);

      // Only the caller. The filter is still comma separated, which two
      // roles makes pointless to exercise here and worth keeping in the
      // schema: `roles` parses a list and nothing about it assumes two.
      expect(res.body.meta.totalItems).toBe(1);
      expect(res.body.items.map((u: { role: string }) => u.role)).toEqual(['admin']);
    });

    it('rejects a role nobody has', async () => {
      const caller = await admin();

      const res = await request(server)
        .get(`${PREFIX}/admin/users?role=superuser`)
        .set('Authorization', caller.header);

      expect(res.status).toBe(422);
      // Keyed by the failing element, `role.0`, because the filter validates
      // each item of the split list. The existing enquiry status filter
      // reports the same way.
      expect(Object.keys(res.body.error.details)[0]).toMatch(/^role/);
    });

    it('separates suspended accounts from live ones', async () => {
      const caller = await admin();
      const suspended = await makeUser('user', { disabledAt: new Date() });

      const disabled = await request(server)
        .get(`${PREFIX}/admin/users?status=disabled`)
        .set('Authorization', caller.header);

      expect(disabled.body.items).toHaveLength(1);
      expect(disabled.body.items[0].id).toBe(suspended.id);

      const active = await request(server)
        .get(`${PREFIX}/admin/users?status=active`)
        .set('Authorization', caller.header);

      expect(active.body.items).toHaveLength(1);
      expect(active.body.items[0].id).toBe(caller.id);
    });

    it('searches an address or a display name, case insensitively', async () => {
      const caller = await admin();
      await makeUser('user', {
        email: 'nomsa@elsewhere.org',
        displayName: 'Nomsa',
      });

      const byEmail = await request(server)
        .get(`${PREFIX}/admin/users?search=ELSEWHERE`)
        .set('Authorization', caller.header);

      expect(byEmail.body.items).toHaveLength(1);

      const byName = await request(server)
        .get(`${PREFIX}/admin/users?search=nomsa`)
        .set('Authorization', caller.header);

      expect(byName.body.items).toHaveLength(1);
    });

    it('pages, and counts the whole filtered set rather than the page', async () => {
      const caller = await admin();
      await makeUser('user');
      await makeUser('user');

      const res = await request(server)
        .get(`${PREFIX}/admin/users?page=2&pageSize=2`)
        .set('Authorization', caller.header);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.meta).toMatchObject({ page: 2, totalItems: 3, totalPages: 2 });
    });
  });

  describe('GET /admin/users/:id', () => {
    it('reads one account', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await request(server)
        .get(`${PREFIX}/admin/users/${target.id}`)
        .set('Authorization', caller.header);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: target.id,
        email: target.email,
        role: 'user',
        disabledAt: null,
        onboardingCompletedAt: null,
      });
    });

    it('answers 404 for an id nobody has', async () => {
      const caller = await admin();

      const res = await request(server)
        .get(`${PREFIX}/admin/users/b0a1c2d3-0000-4000-8000-000000000001`)
        .set('Authorization', caller.header);

      expect(res.status).toBe(404);
    });

    it('rejects an id that is not a uuid', async () => {
      const caller = await admin();

      const res = await request(server)
        .get(`${PREFIX}/admin/users/not-a-uuid`)
        .set('Authorization', caller.header);

      expect(res.status).toBe(422);
    });
  });

  describe('PATCH /admin/users/:id', () => {
    async function patch(
      caller: { header: string },
      id: string,
      body: Record<string, unknown>,
    ) {
      return request(server)
        .patch(`${PREFIX}/admin/users/${id}`)
        .set('Authorization', caller.header)
        .send(body);
    }

    /** Sign in for real, so there is a live refresh cookie to cut. */
    async function signIn(email: string) {
      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email, password: PASSWORD });

      const cookies = res.headers['set-cookie'] as unknown as string[];

      return cookies.find((c) => c.startsWith('sc_rt='))?.split(';')[0] as string;
    }

    it('refuses an ordinary user', async () => {
      const reader = await makeUser('user');
      const target = await makeUser('user');

      const res = await patch(reader, target.id, { role: 'admin' });

      expect(res.status).toBe(403);
    });

    it('promotes a user to admin', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, { role: 'admin' });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('admin');
    });

    it('suspends an account and cuts its sessions', async () => {
      const caller = await admin();
      const target = await makeUser('user');
      const cookie = await signIn(target.email);

      const res = await patch(caller, target.id, { disabled: true });

      expect(res.status).toBe(200);
      expect(res.body.disabledAt).not.toBeNull();

      // The refresh cookie is dead too, so nothing can mint another token.
      const refreshed = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', cookie);

      expect(refreshed.status).toBe(401);
      expect(await db.$count(refreshTokens, eq(refreshTokens.userId, target.id))).toBe(
        1,
      );
    });

    it('refuses the access token a suspended account is already holding', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { disabled: true });

      // The token is unexpired and correctly signed. Before `requireAuth` read
      // the row, this answered 200 for the rest of its fifteen minutes.
      const res = await request(server)
        .get(`${PREFIX}/auth/me`)
        .set('Authorization', target.header);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
    });

    it('takes the admin routes off a demoted admin at once', async () => {
      const caller = await admin();
      const target = await makeUser('admin');

      await patch(caller, target.id, { role: 'user' });

      // The token still says `role: admin`; the row is what is believed.
      const res = await request(server)
        .get(`${PREFIX}/admin/users`)
        .set('Authorization', target.header);

      expect(res.status).toBe(403);
    });

    it('stops a suspended account signing in again', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { disabled: true });

      const res = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: target.email, password: PASSWORD });

      expect(res.status).toBe(401);
    });

    it('restores a suspended account', async () => {
      const caller = await admin();
      const target = await makeUser('user', { disabledAt: new Date() });

      const res = await patch(caller, target.id, { disabled: false });

      expect(res.body.disabledAt).toBeNull();

      const login = await request(server)
        .post(`${PREFIX}/auth/login`)
        .send({ email: target.email, password: PASSWORD });

      expect(login.status).toBe(200);
    });

    it('cuts the sessions of a demoted user, so the new role bites at once', async () => {
      const caller = await admin();
      const target = await makeUser('admin');
      const cookie = await signIn(target.email);

      await patch(caller, target.id, { role: 'user' });

      const refreshed = await request(server)
        .post(`${PREFIX}/auth/refresh`)
        .set('Cookie', cookie);

      expect(refreshed.status).toBe(401);
    });

    it('records the change, before and after', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { role: 'admin', disabled: true });

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, target.id));

      expect(entry.action).toBe('user.update');
      expect(entry.actorUserId).toBe(caller.id);
      expect(entry.beforeData).toMatchObject({ role: 'user', disabledAt: null });
      expect(entry.afterData).toMatchObject({ role: 'admin' });
    });

    it('will not let an admin change their own role', async () => {
      const caller = await admin();

      const res = await patch(caller, caller.id, { role: 'user' });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('another admin');
    });

    it('will not let an admin disable themselves, which is what protects the last one', async () => {
      const caller = await admin();

      const res = await patch(caller, caller.id, { disabled: true });

      expect(res.status).toBe(403);
      expect(await db.$count(users, eq(users.id, caller.id))).toBe(1);
    });

    it('refuses a body that asks for nothing', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, {});

      expect(res.status).toBe(422);
    });

    it('refuses a role that does not exist', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, { role: 'superuser' });

      expect(res.status).toBe(422);
    });

    it('answers 404 for an id nobody has', async () => {
      const caller = await admin();

      const res = await patch(caller, 'b0a1c2d3-0000-4000-8000-000000000001', {
        role: 'admin',
      });

      expect(res.status).toBe(404);
    });
  });

  /**
   * The municipalities an account may open. This is the only screen that
   * writes them, so a gap here is a gap in the whole feature: the API side of
   * the gate is tested in `profile/municipality-access.service.spec.ts`, and
   * these are about the directory's ability to set it.
   */
  describe('PATCH /admin/users/:id municipalities', () => {
    beforeEach(seedRegister);

    async function patch(
      caller: { header: string },
      id: string,
      body: Record<string, unknown>,
    ) {
      return request(server)
        .patch(`${PREFIX}/admin/users/${id}`)
        .set('Authorization', caller.header)
        .send(body);
    }

    /** What is actually stored for one account, as codes. */
    async function storedCodes(userId: string): Promise<string[]> {
      const rows = await db
        .select({ code: municipality.demarcationCode })
        .from(userMunicipalityAccess)
        .innerJoin(
          municipality,
          eq(municipality.id, userMunicipalityAccess.municipalityId),
        )
        .where(eq(userMunicipalityAccess.userId, userId));

      return rows.map((row) => row.code).sort();
    }

    it('assigns municipalities and reports them back', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });

      expect(res.status).toBe(200);
      expect(res.body.municipalities).toEqual([
        { code: 'ZZ1', name: 'ZZ1 Test Municipality', provinceAbbreviation: 'WC' },
      ]);
      expect(await storedCodes(target.id)).toEqual(['ZZ1']);
    });

    /**
     * Sent whole, so the second request is the whole answer and not an
     * addition to the first. A diff-based implementation would leave ZZ1
     * behind here.
     */
    it('replaces the set rather than adding to it', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });
      await patch(caller, target.id, { municipalityCodes: ['ZZ2'] });

      expect(await storedCodes(target.id)).toEqual(['ZZ2']);
    });

    /** The only way to withdraw every assignment, so it cannot be a no-op. */
    it('takes every assignment away for an empty list', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { municipalityCodes: ['ZZ1', 'ZZ2'] });
      const res = await patch(caller, target.id, { municipalityCodes: [] });

      expect(res.status).toBe(200);
      expect(res.body.municipalities).toEqual([]);
      expect(await storedCodes(target.id)).toEqual([]);
    });

    /** A PATCH about something else must not quietly clear the assignments. */
    it('leaves them alone when the field is absent', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });
      await patch(caller, target.id, { disabled: true });

      expect(await storedCodes(target.id)).toEqual(['ZZ1']);
    });

    it('lower cases and de-duplicates the codes it is given', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, {
        municipalityCodes: ['zz1', 'ZZ1'],
      });

      expect(res.status).toBe(200);
      expect(await storedCodes(target.id)).toEqual(['ZZ1']);
    });

    /**
     * Named rather than dropped. Silently ignoring a code would answer 200 to
     * an admin who has just mistyped one, and leave them believing the access
     * was granted.
     */
    it('refuses a code that names no municipality, and writes nothing', async () => {
      const caller = await admin();
      const target = await makeUser('user');
      await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });

      const res = await patch(caller, target.id, {
        municipalityCodes: ['ZZ2', 'NOPE'],
      });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual({ municipalityCodes: ['NOPE'] });
      expect(await storedCodes(target.id)).toEqual(['ZZ1']);
    });

    /**
     * An admin may not change their own role or suspend themselves, which is
     * what keeps the last admin reachable. Assigning municipalities is
     * neither dangerous nor irreversible, so the same guard must not catch it.
     */
    it('lets an admin assign municipalities to their own account', async () => {
      const caller = await admin();

      const res = await patch(caller, caller.id, { municipalityCodes: ['ZZ1'] });

      expect(res.status).toBe(200);
      expect(await storedCodes(caller.id)).toEqual(['ZZ1']);
    });

    /**
     * Access is read from the table on every request rather than carried in
     * the token, so there is nothing to cut short. Revoking here would sign
     * somebody out for an edit that takes effect on their next call anyway.
     */
    it("does not revoke the user's sessions", async () => {
      const caller = await admin();
      const target = await makeUser('user');
      await db.insert(refreshTokens).values({
        userId: target.id,
        tokenHash: 'a'.repeat(64),
        expiresAt: new Date(Date.now() + 60_000),
      });

      await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });

      const rows = await db
        .select({ revokedAt: refreshTokens.revokedAt })
        .from(refreshTokens)
        .where(eq(refreshTokens.userId, target.id));

      expect(rows).toHaveLength(1);
      expect(rows[0].revokedAt).toBeNull();
    });

    /** Codes and not ids, so the trail still reads once a row is gone. */
    it('records the change as codes in the audit log', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });
      await patch(caller, target.id, { municipalityCodes: ['ZZ2'] });

      const rows = await db
        .select({ before: auditLog.beforeData, after: auditLog.afterData })
        .from(auditLog)
        .where(eq(auditLog.entityId, target.id));

      const last = rows[rows.length - 1];
      expect(last.before).toMatchObject({ municipalityCodes: ['ZZ1'] });
      expect(last.after).toMatchObject({ municipalityCodes: ['ZZ2'] });
    });

    /**
     * An admin reaches every municipality by role, and the record says so
     * rather than leaving four screens to work it out from `role`. The stored
     * assignments are still reported, so a demotion does not lose them.
     */
    it('reports an admin as reaching every municipality', async () => {
      const caller = await admin();
      const target = await makeUser('admin');

      const res = await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });

      expect(res.body.hasEveryMunicipality).toBe(true);
      expect(res.body.municipalities).toHaveLength(1);
    });

    it('reports an ordinary user as not reaching every municipality', async () => {
      const caller = await admin();
      const target = await makeUser('user');

      const res = await patch(caller, target.id, { municipalityCodes: ['ZZ1'] });

      expect(res.body.hasEveryMunicipality).toBe(false);
    });
  });
});
