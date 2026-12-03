import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { resetEnv } from '../config/env';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { users } from '../db/schema/users';
import { ensureBootstrapAdmin } from './bootstrap-admin';
import { passwordHasher } from './password';

/** Real Postgres, skipped rather than failed when there is none. */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

const EMAIL = 'bootstrap@example.test';
const PASSWORD = 'a-sufficiently-long-password';

/**
 * Point the configuration at a bootstrap admin, or at none.
 *
 * `resetEnv` after every change, because `env()` memoises: without it the
 * first value read in this file would be the only one any test sees.
 */
function configure(email?: string, password?: string): void {
  if (email === undefined) {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
  } else {
    process.env.ADMIN_EMAIL = email;
    process.env.ADMIN_PASSWORD = password;
  }

  resetEnv();
}

async function findUser(email: string) {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
    .limit(1);

  return row;
}

describe.skipIf(!reachable)('ensureBootstrapAdmin', () => {
  beforeAll(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
  });

  afterEach(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
    configure(undefined);
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('creates a verified admin when the address has no account', async () => {
    configure(EMAIL, PASSWORD);

    await ensureBootstrapAdmin();

    const created = await findUser(EMAIL);

    expect(created.role).toBe('admin');
    // Already verified, or `requireVerified` would shut the new admin out of
    // every route the account exists to reach.
    expect(created.emailVerifiedAt).not.toBeNull();
    expect(created.disabledAt).toBeNull();
    expect(await passwordHasher.verify(created.passwordHash, PASSWORD)).toBe(true);
  });

  it('records the account with no actor, because no person made it', async () => {
    configure(EMAIL, PASSWORD);

    await ensureBootstrapAdmin();

    const [row] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, 'users'));

    expect(row.action).toBe('create');
    expect(row.actorUserId).toBeNull();
    expect(row.afterData).toMatchObject({ role: 'admin', source: 'bootstrap' });
  });

  it('is idempotent across restarts', async () => {
    configure(EMAIL, PASSWORD);

    await ensureBootstrapAdmin();
    await ensureBootstrapAdmin();

    const all = await db.select().from(users);

    expect(all).toHaveLength(1);
  });

  it('leaves an existing account alone, password and role included', async () => {
    // The case that matters: somebody already has this address, and a restart
    // must not reset their password or quietly promote them. Only
    // `PATCH /admin/users/:id` changes a role, and it names who did it.
    const passwordHash = await passwordHasher.hash('their-own-password');
    await db.insert(users).values({ email: EMAIL, passwordHash, role: 'user' });

    configure(EMAIL, PASSWORD);
    await ensureBootstrapAdmin();

    const after = await findUser(EMAIL);

    expect(after.role).toBe('user');
    expect(after.passwordHash).toBe(passwordHash);
    expect(await passwordHasher.verify(after.passwordHash, PASSWORD)).toBe(false);
  });

  it('does nothing when no bootstrap admin is configured', async () => {
    configure(undefined);

    await ensureBootstrapAdmin();

    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('matches an existing address whatever its case', async () => {
    const passwordHash = await passwordHasher.hash('their-own-password');
    await db.insert(users).values({ email: EMAIL, passwordHash, role: 'user' });

    configure('BootStrap@Example.TEST', PASSWORD);
    await ensureBootstrapAdmin();

    // One row, not a second account that `users_email_key` would have
    // rejected anyway. The point is that it never got as far as the insert.
    expect(await db.select().from(users)).toHaveLength(1);
    expect((await findUser(EMAIL)).role).toBe('user');
  });
});
