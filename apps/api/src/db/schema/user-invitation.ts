import { sql } from 'drizzle-orm';
import { check, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { citext } from './_custom-types';
import { userRole, users } from './users';

/**
 * The administrative user-creation process. The invitee sets their own
 * password against a single-use hashed token, so no admin ever handles
 * someone else's credential.
 *
 * Resending rewrites `token_hash`, `expires_at` and `last_sent_at` on this
 * row rather than inserting another, so one invitation keeps one id however
 * often it is sent and the previous link stops working the moment the new one
 * is minted. `created_at` stays the first send.
 */
export const userInvitation = pgTable(
  'user_invitation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: citext('email').notNull(),
    role: userRole('role').notNull().default('user'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedUserId: uuid('accepted_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /**
     * Set by an admin taking the invitation back. Its own column rather than
     * an `expires_at` pulled into the past, because the directory has to tell
     * a link somebody withdrew from one that merely ran out.
     */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_user_invitation_email').on(table.email),
    check('chk_user_invitation_expiry', sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      'chk_user_invitation_revoked_or_accepted',
      sql`${table.revokedAt} is null or ${table.acceptedAt} is null`,
    ),
  ],
);

export type UserInvitation = typeof userInvitation.$inferSelect;
export type NewUserInvitation = typeof userInvitation.$inferInsert;
