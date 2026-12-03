import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { indexScope } from './index-scope';
import { reportingPeriod } from './reporting-period';

/**
 * The Key insights tab: strengths, risks and things to watch, as ordered
 * bullets per scope per period.
 *
 * `sci_score` already carries single narrative columns such as `risk_posture`
 * and `executive_judgement`. Those are the analyst's one-paragraph summaries.
 * This is the bulleted list the UI renders beside them, which is a different
 * shape and cannot live in a single column.
 */
export const scopeInsight = pgTable(
  'scope_insight',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    indexScopeId: uuid('index_scope_id')
      .notNull()
      .references(() => indexScope.id, { onDelete: 'cascade' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    insightType: varchar('insight_type', { length: 20 }).notNull(),
    displayOrder: smallint('display_order').notNull().default(0),
    body: text('body').notNull(),
    sourceReference: text('source_reference'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_scope_insight_order').on(
      table.indexScopeId,
      table.reportingPeriodId,
      table.insightType,
      table.displayOrder,
    ),
    check(
      'chk_scope_insight_type',
      sql`${table.insightType} IN ('strength', 'risk', 'watch', 'opportunity')`,
    ),
  ],
);

export type ScopeInsight = typeof scopeInsight.$inferSelect;
export type NewScopeInsight = typeof scopeInsight.$inferInsert;

// trg_scope_insight_updated_at has no Drizzle equivalent, see TRIGGERS.md.
