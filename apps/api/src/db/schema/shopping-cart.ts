import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * A cart, belonging either to a signed-in user or to an anonymous session.
 *
 * Both columns are nullable so a visitor can fill a cart before registering
 * and keep it afterwards, but a cart with neither can never be found again,
 * which is what the owner check rules out.
 */
export const shoppingCart = pgTable(
  'shopping_cart',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: varchar('session_key', { length: 64 }),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // At most one active cart per user, and one per session. Two active carts
    // means the drawer shows one and checkout charges the other.
    uniqueIndex('uq_shopping_cart_active_user')
      .on(table.userId)
      .where(sql`${table.status} = 'active' AND ${table.userId} IS NOT NULL`),
    uniqueIndex('uq_shopping_cart_active_session')
      .on(table.sessionKey)
      .where(sql`${table.status} = 'active' AND ${table.sessionKey} IS NOT NULL`),
    check(
      'chk_shopping_cart_status',
      sql`${table.status} IN ('active', 'converted', 'abandoned')`,
    ),
    check(
      'chk_shopping_cart_owner',
      sql`num_nonnulls(${table.userId}, ${table.sessionKey}) >= 1`,
    ),
  ],
);

export type ShoppingCart = typeof shoppingCart.$inferSelect;
export type NewShoppingCart = typeof shoppingCart.$inferInsert;

// trg_shopping_cart_updated_at has no Drizzle equivalent, see TRIGGERS.md.
