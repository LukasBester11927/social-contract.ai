import { eq, sql } from 'drizzle-orm';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { users } from '../db/schema/users';
import { isUniqueViolation } from '../db/errors';
import { passwordHasher } from './password';

/**
 * Create the first admin from configuration, if there is not one already.
 *
 * Every other account has somebody to vouch for it: an admin sends an
 * invitation and the invitee redeems it. The first admin has nobody, and with
 * self-service registration switched off there is no route that will make one
 * either, so an empty database would otherwise be a system with no way in.
 * `npm run db:seed` covers a developer's machine and deliberately refuses to
 * run anywhere else; this covers everywhere else.
 *
 * Only ever creates. An address that already has an account is left exactly as
 * it is, whatever its role and whatever its password, because a restart that
 * quietly reset an admin's password would hand the account to anyone who can
 * read the environment. Promoting an existing user is a job for
 * `PATCH /admin/users/:id`, which leaves an audit row naming who did it.
 *
 * The account is created already verified. The proof `/auth/verify-email` asks
 * for is that somebody opened a link sent to the address; here the operator
 * typed the address into the server's own configuration, which is a stronger
 * claim than the mail round trip, and `requireVerified` guards every admin
 * route so an unverified one could not use them anyway.
 *
 * @returns Nothing. Failure is logged, never thrown: an API that will not
 *   start because it could not write an optional row is worse than one
 *   running without it, and the log says which happened.
 */
export async function ensureBootstrapAdmin(): Promise<void> {
  const config = env();
  const email = config.ADMIN_EMAIL;
  const password = config.ADMIN_PASSWORD;

  // `loadEnv` refuses to boot with only one of the pair, so this is the
  // "neither was set" case: the ordinary one, and not worth a log line.
  if (!email || !password) {
    return;
  }

  try {
    const [existing] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email))
      .limit(1);

    if (existing) {
      logger.info(
        { email, role: existing.role },
        'ADMIN_EMAIL already has an account, leaving it alone',
      );
      return;
    }

    const passwordHash = await passwordHasher.hash(password);

    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email,
          passwordHash,
          displayName: 'Administrator',
          role: 'admin',
          emailVerifiedAt: new Date(),
        })
        .returning();

      // No actor: this one was not created by a person. A null
      // `actor_user_id` reads as "the system did it", which is the truth and
      // is what the column already means for anything else with no signed-in
      // author.
      await tx.insert(auditLog).values({
        action: 'create',
        entityType: 'users',
        entityId: created.id,
        afterData: { email: created.email, role: created.role, source: 'bootstrap' },
      });
    });

    logger.warn(
      { email },
      'Created the bootstrap admin account. Sign in and change the password.',
    );
  } catch (error) {
    // Two processes starting at once both find no row and both insert. The
    // loser of that race is not a problem: the account it wanted exists.
    if (isUniqueViolation(error)) {
      logger.info({ email }, 'Bootstrap admin was created by another instance');
      return;
    }

    logger.error({ err: error, email }, 'Could not create the bootstrap admin');
  }
}
