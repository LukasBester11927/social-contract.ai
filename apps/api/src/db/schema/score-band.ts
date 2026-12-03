import { sql } from 'drizzle-orm';
import {
  check,
  numeric,
  pgTable,
  smallint,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const scoreBand = pgTable(
  'score_band',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 30 }).notNull().unique(),
    name: varchar('name', { length: 60 }).notNull(),
    description: text('description'),
    minScore: numeric('min_score', { precision: 4, scale: 2 }).notNull(),
    maxScore: numeric('max_score', { precision: 4, scale: 2 }).notNull(),
    colourToken: varchar('colour_token', { length: 30 }).notNull(),
    displayOrder: smallint('display_order').notNull().default(0),
  },
  (table) => [
    check('chk_score_band_range', sql`${table.maxScore} > ${table.minScore}`),
    check(
      'chk_score_band_bounds',
      sql`${table.minScore} >= 0 AND ${table.maxScore} <= 10`,
    ),
  ],
);

export type ScoreBand = typeof scoreBand.$inferSelect;
export type NewScoreBand = typeof scoreBand.$inferInsert;
