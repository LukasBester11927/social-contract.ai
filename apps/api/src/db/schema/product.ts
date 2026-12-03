import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { indexScope } from './index-scope';
import { publication } from './publication';

/**
 * Something that can be bought: a dashboard, a document, or a bundle of both.
 *
 * Prices are integer cents, never floats. Money in a double is how you end up
 * with an invoice for R 1 499.9999999999998.
 */
export const product = pgTable(
  'product',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sku: varchar('sku', { length: 60 }).notNull().unique(),
    productType: varchar('product_type', { length: 30 }).notNull(),
    /** What a dashboard product grants access to. */
    indexScopeId: uuid('index_scope_id').references(() => indexScope.id, {
      onDelete: 'restrict',
    }),
    /** What a publication product grants access to. */
    publicationId: uuid('publication_id').references(() => publication.id, {
      onDelete: 'restrict',
    }),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ZAR'),
    /** Null means perpetual. A number bounds the entitlement in days. */
    accessDays: integer('access_days'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_product_active')
      .on(table.isActive, table.productType)
      .where(sql`${table.isActive}`),
    check(
      'chk_product_type',
      sql`${table.productType} IN ('dashboard', 'publication', 'bundle')`,
    ),
    check('chk_product_price', sql`${table.priceCents} >= 0`),
    check(
      'chk_product_access_days',
      sql`${table.accessDays} IS NULL OR ${table.accessDays} > 0`,
    ),
    // A product sells access to exactly one thing, or is a named bundle that
    // points at neither. Two targets on one row makes the entitlement it
    // grants ambiguous.
    check(
      'chk_product_target',
      sql`(${table.productType} = 'dashboard'   AND ${table.indexScopeId} IS NOT NULL AND ${table.publicationId} IS NULL) OR
          (${table.productType} = 'publication' AND ${table.publicationId} IS NOT NULL AND ${table.indexScopeId} IS NULL) OR
          (${table.productType} = 'bundle'      AND ${table.indexScopeId} IS NULL     AND ${table.publicationId} IS NULL)`,
    ),
  ],
);

export type Product = typeof product.$inferSelect;
export type NewProduct = typeof product.$inferInsert;
