import { sql } from 'drizzle-orm';
import {
  char,
  check,
  pgTable,
  smallint,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const municipalityType = pgTable(
  'municipality_type',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 20 }).notNull().unique(),
    name: varchar('name', { length: 100 }).notNull(),
    shortLabel: varchar('short_label', { length: 20 }).notNull(),
    /** Official Municipal Structures Act classification: A, B or C. */
    categoryLetter: char('category_letter', { length: 1 }).notNull(),
    description: text('description'),
    displayOrder: smallint('display_order').notNull().default(0),
  },
  (table) => [
    check(
      'chk_municipality_type_letter',
      sql`${table.categoryLetter} IN ('A', 'B', 'C')`,
    ),
  ],
);

export type MunicipalityType = typeof municipalityType.$inferSelect;
export type NewMunicipalityType = typeof municipalityType.$inferInsert;
