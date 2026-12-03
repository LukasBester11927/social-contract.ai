import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { mediaAsset } from './media-asset';
import { users } from './users';

/** A placed order. Payment details, once there is a payment provider. */
export const customerOrder = pgTable(
  'customer_order',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Human-quotable reference, distinct from the uuid. */
    orderNumber: varchar('order_number', { length: 30 }).notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    subtotalCents: bigint('subtotal_cents', { mode: 'number' }).notNull(),
    taxCents: bigint('tax_cents', { mode: 'number' }).notNull().default(0),
    totalCents: bigint('total_cents', { mode: 'number' }).notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ZAR'),
    paymentProvider: varchar('payment_provider', { length: 40 }),
    paymentReference: varchar('payment_reference', { length: 120 }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    invoiceAssetId: uuid('invoice_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_customer_order_user').on(table.userId, table.createdAt.desc()),
    check(
      'chk_customer_order_status',
      sql`${table.status} IN ('pending', 'paid', 'failed', 'refunded', 'cancelled')`,
    ),
    check(
      'chk_customer_order_amounts',
      sql`${table.subtotalCents} >= 0 AND ${table.taxCents} >= 0`,
    ),
    // The arithmetic has to hold. An order whose total does not equal its
    // parts is a reconciliation problem nobody finds until an audit.
    check(
      'chk_customer_order_total',
      sql`${table.totalCents} = ${table.subtotalCents} + ${table.taxCents}`,
    ),
    check(
      'chk_customer_order_paid',
      sql`${table.status} <> 'paid' OR ${table.paidAt} IS NOT NULL`,
    ),
  ],
);

export type CustomerOrder = typeof customerOrder.$inferSelect;
export type NewCustomerOrder = typeof customerOrder.$inferInsert;

// trg_customer_order_updated_at has no Drizzle equivalent, see TRIGGERS.md.
