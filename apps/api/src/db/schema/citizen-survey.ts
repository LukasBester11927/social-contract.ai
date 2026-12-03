import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * A citizen feedback survey: five questions, rated 1 to 10, run monthly.
 *
 * Feeds the Citizen Score metric. Whether responses reach that metric raw or
 * pass through analyst review first is still undecided, which is why nothing
 * here writes to `metric_value`.
 */
export const citizenSurvey = pgTable(
  'citizen_survey',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 50 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    cadence: varchar('cadence', { length: 20 }).notNull(),
    scaleMin: smallint('scale_min').notNull().default(1),
    scaleMax: smallint('scale_max').notNull().default(10),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_citizen_survey_cadence',
      sql`${table.cadence} IN ('monthly', 'quarterly', 'annual')`,
    ),
    check(
      'chk_citizen_survey_scale',
      sql`${table.scaleMax} > ${table.scaleMin} AND ${table.scaleMin} >= 0`,
    ),
  ],
);

export type CitizenSurvey = typeof citizenSurvey.$inferSelect;
export type NewCitizenSurvey = typeof citizenSurvey.$inferInsert;
