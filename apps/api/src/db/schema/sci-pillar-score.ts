import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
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
import { pillar } from './pillar';
import { reportingPeriod } from './reporting-period';
import { scoreBand } from './score-band';

/**
 * Grain: scope x pillar x period. weight_applied is copied onto the row at
 * import time, so reweighting a model later does not silently rewrite
 * published history.
 */
export const sciPillarScore = pgTable(
  'sci_pillar_score',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    indexScopeId: uuid('index_scope_id')
      .notNull()
      .references(() => indexScope.id, { onDelete: 'cascade' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    pillarId: uuid('pillar_id')
      .notNull()
      .references(() => pillar.id, { onDelete: 'restrict' }),
    score: numeric('score', { precision: 4, scale: 2 }).notNull(),
    weightApplied: numeric('weight_applied', { precision: 6, scale: 4 }),
    weightedScore: numeric('weighted_score', { precision: 6, scale: 4 }),
    /**
     * The share of this pillar's weight that had data behind it, 0 to 1.
     *
     * The pillar score is a weighted mean over the metrics marked available,
     * so a pillar assessed on half its metrics still reports a number between
     * 0 and 10 and looks exactly as solid as one assessed on all of them.
     * This is the only thing that separates them.
     */
    dataCompleteness: numeric('data_completeness', { precision: 5, scale: 4 }),
    scoreBandId: uuid('score_band_id').references(() => scoreBand.id, {
      onDelete: 'set null',
    }),
    basis: varchar('basis', { length: 20 }).notNull().default('actual'),
    judgement: text('judgement'),
    keyUpdate: text('key_update'),
    displayOrder: smallint('display_order').notNull().default(0),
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
    uniqueIndex('uq_pillar_score_grain')
      .on(table.indexScopeId, table.reportingPeriodId, table.pillarId)
      .where(sql`${table.supersededAt} IS NULL`),
    index('idx_pillar_score_period').on(table.reportingPeriodId, table.pillarId),
    index('idx_pillar_score_scope').on(table.indexScopeId, table.reportingPeriodId),
    check('chk_pillar_score_range', sql`${table.score} >= 0 AND ${table.score} <= 10`),
    check(
      'chk_pillar_score_weight',
      sql`${table.weightApplied} IS NULL OR (${table.weightApplied} > 0 AND ${table.weightApplied} <= 1)`,
    ),
    check(
      'chk_pillar_score_completeness',
      sql`${table.dataCompleteness} IS NULL OR (${table.dataCompleteness} >= 0 AND ${table.dataCompleteness} <= 1)`,
    ),
    check(
      'chk_pillar_score_basis',
      sql`${table.basis} IN ('actual', 'backcast', 'estimate')`,
    ),
  ],
);

export type SciPillarScore = typeof sciPillarScore.$inferSelect;
export type NewSciPillarScore = typeof sciPillarScore.$inferInsert;

// trg_pillar_score_updated_at has no Drizzle equivalent, see TRIGGERS.md.
