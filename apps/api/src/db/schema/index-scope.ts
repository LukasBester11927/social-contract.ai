import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { country } from './country';
import { municipality } from './municipality';
import { province } from './province';

/**
 * One row per thing that can carry a score: the country, a province, or a
 * municipality. Every score table joins to a single index_scope_id, so
 * "compare a municipality to its province" is a query, not a special case.
 * Exactly one of province_id / municipality_id is set, matching scope_type;
 * see chk_index_scope_shape and the three partial unique indexes below.
 */
export const indexScope = pgTable(
  'index_scope',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scopeType: varchar('scope_type', { length: 20 }).notNull(),
    countryId: uuid('country_id')
      .notNull()
      .references(() => country.id, { onDelete: 'cascade' }),
    provinceId: uuid('province_id').references(() => province.id, {
      onDelete: 'cascade',
    }),
    municipalityId: uuid('municipality_id').references(() => municipality.id, {
      onDelete: 'cascade',
    }),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    displayName: varchar('display_name', { length: 160 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_index_scope_national')
      .on(table.countryId)
      .where(sql`${table.scopeType} = 'national'`),
    uniqueIndex('uq_index_scope_provincial')
      .on(table.provinceId)
      .where(sql`${table.scopeType} = 'provincial'`),
    uniqueIndex('uq_index_scope_municipal')
      .on(table.municipalityId)
      .where(sql`${table.scopeType} = 'municipal'`),
    index('idx_index_scope_type').on(table.scopeType),
    check(
      'chk_index_scope_type',
      sql`${table.scopeType} IN ('national', 'provincial', 'municipal')`,
    ),
    check(
      'chk_index_scope_shape',
      sql`(${table.scopeType} = 'national'   AND ${table.provinceId} IS NULL     AND ${table.municipalityId} IS NULL) OR
          (${table.scopeType} = 'provincial' AND ${table.provinceId} IS NOT NULL AND ${table.municipalityId} IS NULL) OR
          (${table.scopeType} = 'municipal'  AND ${table.provinceId} IS NULL     AND ${table.municipalityId} IS NOT NULL)`,
    ),
  ],
);

export type IndexScope = typeof indexScope.$inferSelect;
export type NewIndexScope = typeof indexScope.$inferInsert;
