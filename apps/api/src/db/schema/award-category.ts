import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, text, uuid, varchar } from 'drizzle-orm/pg-core';

/**
 * The kinds of award the Awards page shows, for example "Provincial
 * recognition".
 *
 * `scope_basis` says what the award is compared within, which is what decides
 * whether `municipality_award.province_id` is meaningful for a given category.
 */
export const awardCategory = pgTable(
  'award_category',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 50 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    scopeBasis: varchar('scope_basis', { length: 20 }).notNull(),
    displayOrder: smallint('display_order').notNull().default(0),
  },
  (table) => [
    check(
      'chk_award_category_basis',
      sql`${table.scopeBasis} IN ('national', 'provincial', 'type')`,
    ),
  ],
);

export type AwardCategory = typeof awardCategory.$inferSelect;
export type NewAwardCategory = typeof awardCategory.$inferInsert;
