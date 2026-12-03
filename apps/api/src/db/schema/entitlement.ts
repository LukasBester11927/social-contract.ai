import { sql } from 'drizzle-orm';
import { check, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { customerOrder } from './customer-order';
import { indexScope } from './index-scope';
import { publication } from './publication';
import { users } from './users';

/**
 * What a user is allowed to see. Every paywall check reads this table.
 *
 * Deliberately separate from `customer_order`: access can also be granted by
 * staff, given as a trial, or revoked after a refund, and none of those are
 * purchases. `source` records which.
 */
export const entitlement = pgTable(
  'entitlement',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    indexScopeId: uuid('index_scope_id').references(() => indexScope.id, {
      onDelete: 'cascade',
    }),
    publicationId: uuid('publication_id').references(() => publication.id, {
      onDelete: 'cascade',
    }),
    customerOrderId: uuid('customer_order_id').references(() => customerOrder.id, {
      onDelete: 'set null',
    }),
    source: varchar('source', { length: 20 }).notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    /** Null never expires. Set from `product.access_days` at purchase. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** Set, never deleted, so a refund leaves a trail. */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    // The access check. Partial, because a revoked entitlement is history and
    // never grants anything.
    index('idx_entitlement_active')
      .on(table.userId, table.indexScopeId)
      .where(sql`${table.revokedAt} IS NULL`),
    index('idx_entitlement_publication')
      .on(table.userId, table.publicationId)
      .where(sql`${table.revokedAt} IS NULL`),
    check(
      'chk_entitlement_source',
      sql`${table.source} IN ('purchase', 'grant', 'trial', 'staff')`,
    ),
    // Exactly one target. An entitlement to both a dashboard and a document is
    // two entitlements, and every access check would have to guess which.
    check(
      'chk_entitlement_target',
      sql`num_nonnulls(${table.indexScopeId}, ${table.publicationId}) = 1`,
    ),
    check(
      'chk_entitlement_window',
      sql`${table.expiresAt} IS NULL OR ${table.expiresAt} > ${table.grantedAt}`,
    ),
    check(
      'chk_entitlement_purchase',
      sql`${table.source} <> 'purchase' OR ${table.customerOrderId} IS NOT NULL`,
    ),
  ],
);

export type Entitlement = typeof entitlement.$inferSelect;
export type NewEntitlement = typeof entitlement.$inferInsert;
