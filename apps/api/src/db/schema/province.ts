import {
  index,
  pgTable,
  smallint,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { country } from './country';

export const province = pgTable(
  'province',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    countryId: uuid('country_id')
      .notNull()
      .references(() => country.id, { onDelete: 'restrict' }),
    code: varchar('code', { length: 10 }).notNull().unique(),
    abbreviation: varchar('abbreviation', { length: 5 }).notNull(),
    name: varchar('name', { length: 100 }).notNull().unique(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    displayOrder: smallint('display_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_province_country').on(table.countryId)],
);

export type Province = typeof province.$inferSelect;
export type NewProvince = typeof province.$inferInsert;
