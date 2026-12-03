import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { ScoringRule } from '../../municipalities/sci-formulas';
import { datasetImport } from './dataset-import';
import { indexScope } from './index-scope';
import { metricDefinition } from './metric-definition';
import { reportingPeriod } from './reporting-period';

export const metricValue = pgTable(
  'metric_value',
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
    /**
     * The score as it stood when the reading was written.
     *
     * Where {@link scoringRule} is set this is a snapshot and not the answer:
     * readers derive the score from the raw value and the rule, so a
     * corrected reading moves its score with it. It is kept because the
     * provincial and national averages are SQL aggregates over this column,
     * and a JSON rule cannot be evaluated in an `avg()`.
     */
    score: numeric('score', { precision: 4, scale: 2 }),
    /**
     * How the raw value becomes the score: the row's `Score /10` formula from
     * the SCI workbook, read into data.
     *
     * On the reading rather than on `metric_definition`, for the reason the
     * weights are: the thresholds belong to the methodology the file was
     * scored under, and a stricter ladder next year must not rescore a year
     * already published. Null for a reading from the flat format or the seed,
     * which state a score and no formula; those keep the stored score.
     */
    scoringRule: jsonb('scoring_rule').$type<ScoringRule>(),
    rawValue: numeric('raw_value', { precision: 18, scale: 4 }),
    /**
     * The reading when it is not a number: an audit opinion, a trend
     * description, anything the workbook units call `enum`.
     *
     * Not a replacement for `raw_value` and not a formatted copy of it. Two
     * of the eighty SCI metrics are scored off a phrase rather than a
     * quantity, and putting that phrase in `raw_value` would mean giving up
     * the column that every average, comparison and chart is computed from.
     * A row sets one or the other, never both.
     */
    rawValueText: text('raw_value_text'),
    /**
     * The workbook's own word for the score: `Strong`, `Moderately Weak`.
     *
     * Derived from the score by a fixed eleven-step ladder, and stored
     * anyway, because that ladder belongs to the methodology version the file
     * was scored under. Recomputing it here would silently restate an old
     * import in today's words.
     */
    assessment: varchar('assessment', { length: 40 }),
    /**
     * This metric's share of its pillar, and of the whole index, as the file
     * applied them.
     *
     * Copied onto the reading for the reason `sci_pillar_score.weight_applied`
     * is: a reweight next year must not rewrite what was published this year.
     * Eight decimal places because the workbook divides evenly between metrics
     * and hands over 0.09876543209876543.
     */
    weightWithinPillar: numeric('weight_within_pillar', { precision: 9, scale: 8 }),
    effectiveWeight: numeric('effective_weight', { precision: 9, scale: 8 }),
    /** The band description the workbook prints beside the score. */
    scoreNote: text('score_note'),
    /**
     * The workbook's citation key for the working papers behind the reading.
     *
     * Text rather than a varchar, as is the methodology version: both are
     * free-typed cells, and a cap here turned one long citation into a failed
     * import transaction and a bare 500.
     */
    evidenceReference: text('evidence_reference'),
    methodologyVersion: text('methodology_version'),
    /** Why this metric carries the weight it does, in the analyst's words. */
    weightRationale: text('weight_rationale'),
    /**
     * Flagged with a star in the workbook: a metric CoGTA reports on in its
     * own right, which the client wants surfaced separately from the score.
     */
    isCogtaPriority: boolean('is_cogta_priority').notNull().default(false),
    evidenceText: text('evidence_text'),
    interpretation: text('interpretation'),
    sourceReference: text('source_reference'),
    dataStatus: varchar('data_status', { length: 20 }).notNull().default('reported'),
    basis: varchar('basis', { length: 20 }).notNull().default('actual'),
    sourceImportId: uuid('source_import_id').references(() => datasetImport.id, {
      onDelete: 'set null',
    }),
    /**
     * When a later upload covering an overlapping date range replaced this
     * row. Null on the row that is read.
     *
     * Replaced rows are kept rather than overwritten, so what a municipality
     * reported before a correction can still be answered. Every read filters
     * on this being null, and the grain is unique only among those rows.
     */
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_metric_value_grain')
      .on(table.indexScopeId, table.metricDefinitionId, table.reportingPeriodId)
      .where(sql`${table.supersededAt} IS NULL`),
    index('idx_metric_value_period_metric').on(
      table.reportingPeriodId,
      table.metricDefinitionId,
    ),
    index('idx_metric_value_scope_period').on(
      table.indexScopeId,
      table.reportingPeriodId,
    ),
    index('idx_metric_value_import').on(table.sourceImportId),
    check(
      'chk_metric_value_status',
      sql`${table.dataStatus} IN ('reported', 'not_available', 'not_applicable')`,
    ),
    check(
      'chk_metric_value_basis',
      sql`${table.basis} IN ('actual', 'backcast', 'estimate')`,
    ),
    check(
      'chk_metric_value_score_range',
      sql`${table.score} IS NULL OR (${table.score} >= 0 AND ${table.score} <= 10)`,
    ),
    check(
      'chk_metric_value_reported_has_value',
      sql`${table.dataStatus} <> 'reported'
          OR ${table.score} IS NOT NULL OR ${table.rawValue} IS NOT NULL
          OR ${table.rawValueText} IS NOT NULL OR ${table.evidenceText} IS NOT NULL`,
    ),
    // A reading is a number or a phrase. Both at once means two answers to
    // the same question, and every reader would have to pick one.
    check(
      'chk_metric_value_one_raw_value',
      sql`${table.rawValue} IS NULL OR ${table.rawValueText} IS NULL`,
    ),
    check(
      'chk_metric_value_weights',
      sql`(${table.weightWithinPillar} IS NULL OR (${table.weightWithinPillar} >= 0 AND ${table.weightWithinPillar} <= 1))
      AND (${table.effectiveWeight}    IS NULL OR (${table.effectiveWeight}    >= 0 AND ${table.effectiveWeight}    <= 1))`,
    ),
  ],
);

export type MetricValue = typeof metricValue.$inferSelect;
export type NewMetricValue = typeof metricValue.$inferInsert;

// trg_metric_value_updated_at has no Drizzle equivalent, see TRIGGERS.md.
