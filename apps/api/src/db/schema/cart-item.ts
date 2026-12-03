import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { product } from './product';
import { shoppingCart } from './shopping-cart';

/** A line in a cart. */
export const cartItem = pgTable(
  'cart_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shoppingCartId: uuid('shopping_cart_id')
      .notNull()
      .references(() => shoppingCart.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'restrict' }),
    quantity: smallint('quantity').notNull().default(1),
    /**
     * Copied from the product when the item goes in, so a price change does
     * not silently rewrite what someone already has in their cart.
     */
    unitPriceCents: bigint('unit_price_cents', { mode: 'number' }).notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Add the same dashboard twice and the quantity goes up. No second line.
    uniqueIndex('uq_cart_item_product').on(table.shoppingCartId, table.productId),
    check('chk_cart_item_quantity', sql`${table.quantity} > 0`),
    check('chk_cart_item_price', sql`${table.unitPriceCents} >= 0`),
  ],
);

export type CartItem = typeof cartItem.$inferSelect;
export type NewCartItem = typeof cartItem.$inferInsert;
