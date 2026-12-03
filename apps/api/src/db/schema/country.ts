import { boolean, char, pgTable, uuid, varchar } from 'drizzle-orm/pg-core';

export const country = pgTable('country', {
  id: uuid('id').primaryKey().defaultRandom(),
  isoCode: char('iso_code', { length: 2 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  currencyCode: char('currency_code', { length: 3 }).notNull().default('ZAR'),
  isActive: boolean('is_active').notNull().default(true),
});

export type Country = typeof country.$inferSelect;
export type NewCountry = typeof country.$inferInsert;
