import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  inet,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext } from './_custom-types';
import { citizenSurvey } from './citizen-survey';
import { municipality } from './municipality';
import { reportingPeriod } from './reporting-period';

/**
 * One person's submission for one municipality in one period.
 *
 * This is the first table in the schema holding personal data from the
 * public, so it needs its own POPIA review before the feature is switched on.
 * The email is here to deduplicate and to verify, not to market to.
 */
export const citizenSurveyResponse = pgTable(
  'citizen_survey_response',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    citizenSurveyId: uuid('citizen_survey_id')
      .notNull()
      .references(() => citizenSurvey.id, { onDelete: 'cascade' }),
    municipalityId: uuid('municipality_id')
      .notNull()
      .references(() => municipality.id, { onDelete: 'cascade' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    respondentEmail: citext('respondent_email').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    captchaPassed: boolean('captcha_passed').notNull().default(false),
    consentGiven: boolean('consent_given').notNull().default(false),
    submittedIp: inet('submitted_ip'),
    userAgent: text('user_agent'),
    /**
     * Set false to drop a response from the Citizen Score without deleting
     * it. Deleting would lose the record of why it was excluded.
     */
    isCounted: boolean('is_counted').notNull().default(true),
    submittedAt: timestamp('submitted_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // One response per person per municipality per period. citext makes the
    // comparison case-insensitive, so Thandi@ and thandi@ are one person.
    uniqueIndex('uq_citizen_survey_response_once').on(
      table.citizenSurveyId,
      table.municipalityId,
      table.reportingPeriodId,
      table.respondentEmail,
    ),
    index('idx_citizen_survey_response_counting')
      .on(table.municipalityId, table.reportingPeriodId)
      .where(sql`${table.isCounted}`),
    // POPIA: no consent, no lawful basis for holding the email address.
    check('chk_citizen_survey_response_consent', sql`${table.consentGiven}`),
  ],
);

export type CitizenSurveyResponse = typeof citizenSurveyResponse.$inferSelect;
export type NewCitizenSurveyResponse = typeof citizenSurveyResponse.$inferInsert;
