import { sql } from 'drizzle-orm';
import {
  check,
  index,
  inet,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * One row per verification link sent.
 *
 * Shaped like `password_reset_token` on purpose: same columns, same rules,
 * because it is the same problem. Only the SHA-256 is stored, so a dump of
 * this table yields nothing anyone can click, and `usedAt` makes a link
 * single use rather than a standing key to the account.
 *
 * Rows are kept after use rather than deleted. "When was this address
 * verified, and from where was the link requested" is the question an audit
 * asks, and a deleted row cannot answer it.
 */
export const emailVerificationToken = pgTable(
  'email_verification_token',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    requestedIp: inet('requested_ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_email_verification_user').on(table.userId),
    // Throttling counts recent rows per user, which is a range scan on this.
    index('idx_email_verification_requested').on(table.userId, table.createdAt),
    check(
      'chk_email_verification_expiry',
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
  ],
);

export type EmailVerificationToken = typeof emailVerificationToken.$inferSelect;
export type NewEmailVerificationToken = typeof emailVerificationToken.$inferInsert;
