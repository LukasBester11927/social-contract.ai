import { index, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { municipality } from './municipality';
import { users } from './users';

/**
 * Which municipalities an account may open a dashboard for. One row per
 * grant, written only by an admin from the user directory.
 *
 * Deliberately not `entitlement`, which can already carry a municipal
 * `index_scope_id`. That table is the commerce record: it has a `source`, an
 * expiry, a revoked-at that a refund writes and an order it may point back
 * to, and it still gates publication downloads. This one has none of that
 * because none of it applies. Somebody's remit does not expire on the same
 * clock a purchase does, and folding the two together would mean every
 * dashboard query carried the revocation and window logic a paywall needs,
 * and every refund risked taking a colleague's day job away with it.
 *
 * References `municipality` rather than `index_scope`, for the same reason:
 * access is assigned per municipality, and going through the scope table
 * would make "which municipalities" a three-table join with a `scope_type`
 * filter that only ever has one value.
 *
 * Both foreign keys cascade. A deleted account should not leave grants
 * behind, and a municipality removed from the register is not something
 * anybody can be assigned to. Neither row is the audit trail: `audit_log`
 * records the change, with the codes in its before and after payloads, and
 * survives both.
 */
export const userMunicipalityAccess = pgTable(
  'user_municipality_access',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    municipalityId: uuid('municipality_id')
      .notNull()
      .references(() => municipality.id, { onDelete: 'cascade' }),
    /** The admin who granted it. Null once that admin's own account is gone. */
    grantedByUserId: uuid('granted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // A grant is a fact, not a count of how many times it was made. The unique
    // index is what lets the assignment be written with `onConflictDoNothing`
    // instead of a read, a diff and a race between two admins doing it at once.
    uniqueIndex('uq_user_municipality_access').on(table.userId, table.municipalityId),
    // Every read is "what may this user open", so the user comes first and the
    // unique index above would serve it. Kept separate because the unique one
    // is a constraint and is free to be reshaped if the key ever changes.
    index('idx_user_municipality_access_user').on(table.userId),
  ],
);

export type UserMunicipalityAccess = typeof userMunicipalityAccess.$inferSelect;
export type NewUserMunicipalityAccess = typeof userMunicipalityAccess.$inferInsert;
