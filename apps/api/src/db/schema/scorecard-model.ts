import {
  boolean,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { municipalityType } from './municipality-type';

export const scorecardModel = pgTable(
  'scorecard_model',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 40 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    municipalityTypeId: uuid('municipality_type_id').references(
      () => municipalityType.id,
      {
        onDelete: 'restrict',
      },
    ),
    version: varchar('version', { length: 20 }).notNull().default('1.0'),
    effectiveFrom: date('effective_from'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_scorecard_model_type').on(table.municipalityTypeId)],
);

export type ScorecardModel = typeof scorecardModel.$inferSelect;
export type NewScorecardModel = typeof scorecardModel.$inferInsert;
