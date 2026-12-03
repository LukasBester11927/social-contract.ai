import {
  boolean,
  index,
  inet,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { citext } from './_custom-types';
import { users } from './users';

/** Backs the contracted rate limiting. Purge after 90 days. */
export const authLoginAttempt = pgTable(
  'auth_login_attempt',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * Which endpoint produced the row. Login and registration share this
     * table but have separate limits, and a successful registration must not
     * look like a successful login to the "failures since the last success"
     * window, so the rows have to be tellable apart.
     */
    kind: varchar('kind', { length: 20 }).notNull().default('login'),
    emailAttempted: citext('email_attempted'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    ipAddress: inet('ip_address'),
    userAgent: text('user_agent'),
    wasSuccessful: boolean('was_successful').notNull(),
    failureReason: varchar('failure_reason', { length: 50 }),
    attemptedAt: timestamp('attempted_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('idx_login_attempt_email').on(
      table.emailAttempted,
      table.attemptedAt.desc().nullsFirst(),
    ),
    index('idx_login_attempt_ip').on(
      table.ipAddress,
      table.attemptedAt.desc().nullsFirst(),
    ),
  ],
);

export type AuthLoginAttempt = typeof authLoginAttempt.$inferSelect;
export type NewAuthLoginAttempt = typeof authLoginAttempt.$inferInsert;
