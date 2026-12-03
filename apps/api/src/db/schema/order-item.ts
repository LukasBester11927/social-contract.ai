import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  smallint,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { customerOrder } from './customer-order';
import { product } from './product';

/**
 * A line on an order.
 *
 * `product_name` and `unit_price_cents` are copied, not joined. Renaming or
 * repricing a product must not rewrite the history of what someone bought.
 */
export const orderItem = pgTable(
  'order_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerOrderId: uuid('customer_order_id')
      .notNull()
      .references(() => customerOrder.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'restrict' }),
    productName: varchar('product_name', { length: 200 }).notNull(),
    quantity: smallint('quantity').notNull(),
    unitPriceCents: bigint('unit_price_cents', { mode: 'number' }).notNull(),
    lineTotalCents: bigint('line_total_cents', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('idx_order_item_order').on(table.customerOrderId),
    check('chk_order_item_quantity', sql`${table.quantity} > 0`),
    check('chk_order_item_price', sql`${table.unitPriceCents} >= 0`),
    check(
      'chk_order_item_line_total',
      sql`${table.lineTotalCents} = ${table.unitPriceCents} * ${table.quantity}`,
    ),
  ],
);

export type OrderItem = typeof orderItem.$inferSelect;
export type NewOrderItem = typeof orderItem.$inferInsert;
