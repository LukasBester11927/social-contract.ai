import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * A span of time that readings and scores are reported against: a first day
 * and a last day, both inclusive, and nothing else.
 *
 * There used to be a type beside the dates (financial year, calendar year,
 * month) with a month number and a calendar year to go with it. An upload
 * names its own dates now, so most periods fitted none of the types, and
 * every reader that filtered on one quietly dropped them: the trend chart
 * drew financial years only, and a two-month upload never reached it. The
 * dates are the whole answer, and anything that wants to call a period a
 * month or a year works it out from them.
 *
 * Shared by every municipality, so two uploads naming the same dates land on
 * the same row and stay comparable.
 */
export const reportingPeriod = pgTable(
  'reporting_period',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * `2024-07-01 to 2025-06-30`, always, written by `periodLabel` from the
     * two dates. Kept as a column because it is what the public `year` query
     * parameter names a period by. Not a generated column, which would be
     * the better guarantee, because Postgres refuses `date::text` there: its
     * output depends on the session's `DateStyle`.
     */
    label: varchar('label', { length: 40 }).notNull().unique(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    /**
     * The period the register-wide pages open on when none is asked for. Set
     * by hand rather than inferred from the newest dates, because one
     * municipality uploading a fortnight would otherwise move every
     * leaderboard to a period nobody else has data in.
     */
    isCurrent: boolean('is_current').notNull().default(false),
    isPublished: boolean('is_published').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_reporting_period_current')
      .on(table.isCurrent)
      .where(sql`${table.isCurrent}`),
    uniqueIndex('uq_reporting_period_range').on(table.periodStart, table.periodEnd),
    check('chk_reporting_period_range', sql`${table.periodEnd} > ${table.periodStart}`),
  ],
);

export type ReportingPeriod = typeof reportingPeriod.$inferSelect;
export type NewReportingPeriod = typeof reportingPeriod.$inferInsert;
