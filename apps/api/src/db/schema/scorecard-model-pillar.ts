import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgTable,
  smallint,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { pillar } from './pillar';
import { scorecardModel } from './scorecard-model';

/**
 * Carries each pillar's weight within a model, as a row rather than code, so
 * a reweight is an UPDATE. The weights for a model must sum to 1; that rule
 * cannot be expressed here, it is a deferred constraint trigger on this
 * table (assert_model_weights_sum_to_one), see TRIGGERS.md.
 */
export const scorecardModelPillar = pgTable(
  'scorecard_model_pillar',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scorecardModelId: uuid('scorecard_model_id')
      .notNull()
      .references(() => scorecardModel.id, { onDelete: 'cascade' }),
    pillarId: uuid('pillar_id')
      .notNull()
      .references(() => pillar.id, { onDelete: 'restrict' }),
    weight: numeric('weight', { precision: 6, scale: 4 }).notNull(),
    displayLabel: varchar('display_label', { length: 120 }),
    displayOrder: smallint('display_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('uq_model_pillar').on(table.scorecardModelId, table.pillarId),
    index('idx_model_pillar_model').on(table.scorecardModelId, table.displayOrder),
    check('chk_model_pillar_weight', sql`${table.weight} > 0 AND ${table.weight} <= 1`),
  ],
);

export type ScorecardModelPillar = typeof scorecardModelPillar.$inferSelect;
export type NewScorecardModelPillar = typeof scorecardModelPillar.$inferInsert;
