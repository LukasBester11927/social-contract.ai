import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { datasetImport } from './dataset-import';
import { indexScope } from './index-scope';
import { metricDefinition } from './metric-definition';
import { reportingPeriod } from './reporting-period';

/**
 * The evidence tab, as an ordered list of labelled blocks.
 *
 * `metric_value.evidence_text` is one paragraph attached to the reading.
 * This is the thing the design actually shows: several blocks per metric,
 * each with its own heading and kind, which an analyst writes and reorders.
 */
export const metricEvidence = pgTable(
  'metric_evidence',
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
    displayOrder: smallint('display_order').notNull().default(0),
    label: varchar('label', { length: 120 }).notNull(),
    body: text('body').notNull(),
    evidenceType: varchar('evidence_type', { length: 30 }).notNull(),
    /** The citation for this block. A source belongs to a claim, not a metric. */
    sourceReference: text('source_reference'),
    sourceImportId: uuid('source_import_id').references(() => datasetImport.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_metric_evidence_order').on(
      table.indexScopeId,
      table.metricDefinitionId,
      table.reportingPeriodId,
      table.displayOrder,
    ),
    index('idx_metric_evidence_lookup').on(
      table.indexScopeId,
      table.reportingPeriodId,
      table.metricDefinitionId,
    ),
    check(
      'chk_metric_evidence_type',
      sql`${table.evidenceType} IN ('finding', 'context', 'risk', 'source', 'action')`,
    ),
  ],
);

export type MetricEvidence = typeof metricEvidence.$inferSelect;
export type NewMetricEvidence = typeof metricEvidence.$inferInsert;

// trg_metric_evidence_updated_at has no Drizzle equivalent, see TRIGGERS.md.
