import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { citizenSurvey } from './citizen-survey';

/** One prompt on a survey, in the order it is asked. */
export const citizenSurveyQuestion = pgTable(
  'citizen_survey_question',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    citizenSurveyId: uuid('citizen_survey_id')
      .notNull()
      .references(() => citizenSurvey.id, { onDelete: 'cascade' }),
    sequenceNumber: smallint('sequence_number').notNull(),
    prompt: text('prompt').notNull(),
    iconKey: varchar('icon_key', { length: 50 }),
    isRequired: boolean('is_required').notNull().default(true),
  },
  (table) => [
    uniqueIndex('uq_citizen_survey_question_sequence').on(
      table.citizenSurveyId,
      table.sequenceNumber,
    ),
    check('chk_citizen_survey_question_sequence', sql`${table.sequenceNumber} > 0`),
  ],
);

export type CitizenSurveyQuestion = typeof citizenSurveyQuestion.$inferSelect;
export type NewCitizenSurveyQuestion = typeof citizenSurveyQuestion.$inferInsert;
