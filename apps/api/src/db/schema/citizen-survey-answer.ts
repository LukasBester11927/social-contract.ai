import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { citizenSurveyQuestion } from './citizen-survey-question';
import { citizenSurveyResponse } from './citizen-survey-response';

/** One rating: this respondent, this question. */
export const citizenSurveyAnswer = pgTable(
  'citizen_survey_answer',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    citizenSurveyResponseId: uuid('citizen_survey_response_id')
      .notNull()
      .references(() => citizenSurveyResponse.id, { onDelete: 'cascade' }),
    citizenSurveyQuestionId: uuid('citizen_survey_question_id')
      .notNull()
      .references(() => citizenSurveyQuestion.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(),
  },
  (table) => [
    uniqueIndex('uq_citizen_survey_answer_once').on(
      table.citizenSurveyResponseId,
      table.citizenSurveyQuestionId,
    ),
    // A static guard only. The real bound is the survey's own scale_min and
    // scale_max, which a CHECK cannot reach across tables. The service layer
    // enforces that; this stops anything absurd reaching the column.
    check('chk_citizen_survey_answer_rating', sql`${table.rating} BETWEEN 0 AND 100`),
  ],
);

export type CitizenSurveyAnswer = typeof citizenSurveyAnswer.$inferSelect;
export type NewCitizenSurveyAnswer = typeof citizenSurveyAnswer.$inferInsert;
