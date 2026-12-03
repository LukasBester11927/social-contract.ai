import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  smallint,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { metricDefinition } from './metric-definition';
import { pillar } from './pillar';
import { scorecardModel } from './scorecard-model';

export const scorecardModelMetric = pgTable(
  'scorecard_model_metric',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scorecardModelId: uuid('scorecard_model_id')
      .notNull()
      .references(() => scorecardModel.id, { onDelete: 'cascade' }),
    metricDefinitionId: uuid('metric_definition_id')
      .notNull()
      .references(() => metricDefinition.id, { onDelete: 'restrict' }),
    pillarId: uuid('pillar_id').references(() => pillar.id, { onDelete: 'restrict' }),
    metricNumber: smallint('metric_number'),
    displayOrder: smallint('display_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('uq_model_metric').on(table.scorecardModelId, table.metricDefinitionId),
    index('idx_model_metric_model').on(table.scorecardModelId, table.displayOrder),
    index('idx_model_metric_pillar').on(table.pillarId),
    check(
      'chk_model_metric_number',
      sql`${table.metricNumber} IS NULL OR ${table.metricNumber} > 0`,
    ),
  ],
);

export type ScorecardModelMetric = typeof scorecardModelMetric.$inferSelect;
export type NewScorecardModelMetric = typeof scorecardModelMetric.$inferInsert;
