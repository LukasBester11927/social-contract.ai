import { boolean, pgTable, smallint, text, uuid, varchar } from 'drizzle-orm/pg-core';

export const pillar = pgTable('pillar', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  description: text('description'),
  iconKey: varchar('icon_key', { length: 50 }),
  colourToken: varchar('colour_token', { length: 30 }),
  displayOrder: smallint('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
});

export type Pillar = typeof pillar.$inferSelect;
export type NewPillar = typeof pillar.$inferInsert;
