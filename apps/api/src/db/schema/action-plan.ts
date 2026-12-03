import {
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { indexScope } from './index-scope';
import { metricDefinition } from './metric-definition';
import { reportingPeriod } from './reporting-period';

/**
 * The Action plan tab: what a municipality intends to do about one metric.
 *
 * Grain matches `metric_value`, one plan per metric per scope per period, so
 * a plan sits directly alongside the reading that prompted it.
 */
export const actionPlan = pgTable(
  'action_plan',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    indexScopeId: uuid('index_scope_id')
      .notNull()
      .references(() => indexScope.id, { onDelete: 'cascade' }),
    metricDefinitionId: uuid('metric_definition_id')
      .notNull()
      .references(() => metricDefinition.id, { onDelete: 'restrict' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    /** Points the plan is expected to move the score by. Can be negative. */
    targetScoreDelta: numeric('target_score_delta', { precision: 5, scale: 2 }),
    /** The band the plan is aiming for, in the client's own wording. */
    targetSciLabel: varchar('target_sci_label', { length: 30 }),
    summary: text('summary'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_action_plan_grain').on(
      table.indexScopeId,
      table.metricDefinitionId,
      table.reportingPeriodId,
    ),
  ],
);

export type ActionPlan = typeof actionPlan.$inferSelect;
export type NewActionPlan = typeof actionPlan.$inferInsert;

// trg_action_plan_updated_at has no Drizzle equivalent, see TRIGGERS.md.
