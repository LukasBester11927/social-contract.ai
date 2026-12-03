import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { datasetImport } from './dataset-import';
import { indexScope } from './index-scope';
import { reportingPeriod } from './reporting-period';
import { scoreBand } from './score-band';
import { scorecardModel } from './scorecard-model';

/** The published index: one row per scope per period. This is what the dashboard renders. */
export const sciScore = pgTable(
  'sci_score',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    indexScopeId: uuid('index_scope_id')
      .notNull()
      .references(() => indexScope.id, { onDelete: 'cascade' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    scorecardModelId: uuid('scorecard_model_id').references(() => scorecardModel.id, {
      onDelete: 'restrict',
    }),
    overallScore: numeric('overall_score', { precision: 4, scale: 2 }).notNull(),
    scoreBandId: uuid('score_band_id').references(() => scoreBand.id, {
      onDelete: 'set null',
    }),
    /** The client's own free-text label from their workbook. Kept distinct from score_band.name. */
    classification: varchar('classification', { length: 200 }),
    basis: varchar('basis', { length: 20 }).notNull().default('actual'),
    /**
     * The four rank columns are written by nothing and read by nothing.
     *
     * Every rank the API serves is derived from the published register at
     * read time, in `municipalities/ranks.ts`, so that a rank cannot
     * contradict the score beside it. They are kept because an import format
     * carrying the analyst's own ranking is still plausible, and dropping a
     * column is the expensive direction to be wrong in. Anything that starts
     * writing them has to decide which of the two wins first.
     */
    nationalRank: integer('national_rank'),
    provincialRank: integer('provincial_rank'),
    typeRank: integer('type_rank'),
    nationalCohortSize: integer('national_cohort_size'),
    previousOverallScore: numeric('previous_overall_score', { precision: 4, scale: 2 }),
    scoreChange: numeric('score_change', { precision: 5, scale: 2 }),
    reportDate: date('report_date'),
    riskPosture: text('risk_posture'),
    primaryUpgradeDriver: text('primary_upgrade_driver'),
    primaryRiskDiscount: text('primary_risk_discount'),
    evidenceBase: text('evidence_base'),
    executiveJudgement: text('executive_judgement'),
    movementInterpretation: text('movement_interpretation'),
    methodNote: text('method_note'),
    isPublished: boolean('is_published').notNull().default(false),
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
    uniqueIndex('uq_sci_score_grain')
      .on(table.indexScopeId, table.reportingPeriodId)
      .where(sql`${table.supersededAt} IS NULL`),
    index('idx_sci_score_leaderboard').on(
      table.reportingPeriodId,
      table.overallScore.desc().nullsFirst(),
    ),
    index('idx_sci_score_published')
      .on(table.reportingPeriodId)
      .where(sql`${table.isPublished}`),
    index('idx_sci_score_import').on(table.sourceImportId),
    index('idx_sci_score_model').on(table.scorecardModelId),
    check(
      'chk_sci_score_range',
      sql`${table.overallScore} >= 0 AND ${table.overallScore} <= 10`,
    ),
    check(
      'chk_sci_score_previous',
      sql`${table.previousOverallScore} IS NULL OR (${table.previousOverallScore} >= 0 AND ${table.previousOverallScore} <= 10)`,
    ),
    check(
      'chk_sci_score_basis',
      sql`${table.basis} IN ('actual', 'backcast', 'estimate')`,
    ),
    check(
      'chk_sci_score_ranks',
      sql`(${table.nationalRank}   IS NULL OR ${table.nationalRank}   > 0)
      AND (${table.provincialRank} IS NULL OR ${table.provincialRank} > 0)
      AND (${table.typeRank}       IS NULL OR ${table.typeRank}       > 0)`,
    ),
    check(
      'chk_sci_score_cohort',
      sql`${table.nationalCohortSize} IS NULL OR ${table.nationalRank} IS NULL
          OR ${table.nationalRank} <= ${table.nationalCohortSize}`,
    ),
  ],
);

export type SciScore = typeof sciScore.$inferSelect;
export type NewSciScore = typeof sciScore.$inferInsert;

// trg_sci_score_updated_at has no Drizzle equivalent, see TRIGGERS.md.
