import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * What a new account told us about itself, once, after verifying its address.
 *
 * One row per user, keyed by `user_id` rather than its own id: there is
 * nothing to point at a second profile with, and a unique constraint that has
 * to be remembered is worse than a primary key that cannot be got wrong.
 *
 * The answers are plain text with no check constraint. The option lists live
 * in `libs/shared/api-types/src/lib/onboarding.ts` and the request schema is
 * what rejects an unknown value, so editing a list is a code change rather
 * than a migration. The cost is that an option removed later still appears in
 * rows already written, which for a survey answer is exactly right: it is a
 * record of what someone said, not a foreign key.
 *
 * Existence of the row is what "onboarding is done" means, so there is no
 * separate flag to fall out of step with it. `completedAt` records when.
 */
export const userProfile = pgTable('user_profile', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  audience: text('audience').notNull(),
  industry: text('industry').notNull(),
  primaryRole: text('primary_role').notNull(),
  dataUse: text('data_use').notNull(),
  discoverySource: text('discovery_source').notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type UserProfile = typeof userProfile.$inferSelect;
export type NewUserProfile = typeof userProfile.$inferInsert;
