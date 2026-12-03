import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  smallint,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { citizenFeedback } from './citizen-feedback';

/**
 * One answer to one rating question on one piece of citizen feedback.
 *
 * A row per answer rather than a column per question or a jsonb blob, so an
 * average per question per municipality is a `GROUP BY` and a question added
 * next year needs no migration. `question_key` is plain text with no check
 * constraint for the reason `user_profile` gives: the list lives in
 * `CITIZEN_FEEDBACK_QUESTIONS` in `libs/shared/api-types`, the request schema
 * is what refuses an unknown key, and a retired question's answers should
 * survive in the rows already written.
 *
 * There is no `municipality_id` here on purpose. The rating reaches its
 * municipality only through `citizen_feedback`, so there is one column that
 * says where, not two that could disagree.
 *
 * The check is 1 to 10, wider than today's `CITIZEN_FEEDBACK_SCALE` of 1 to
 * 5, and that is deliberate. Answers to the retired 1-to-10 questions are
 * still in the table under their old keys, so tightening it would fail the
 * migration on the first of them. The request schema is what holds a new
 * answer to the five-point scale. `feedback.route.spec.ts` posts both ends of
 * it and one past the top, so a scale widened past 10 fails there.
 */
export const citizenFeedbackRating = pgTable(
  'citizen_feedback_rating',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    citizenFeedbackId: uuid('citizen_feedback_id')
      .notNull()
      .references(() => citizenFeedback.id, { onDelete: 'cascade' }),
    questionKey: varchar('question_key', { length: 50 }).notNull(),
    rating: smallint('rating').notNull(),
  },
  (table) => [
    uniqueIndex('uq_citizen_feedback_rating_once').on(
      table.citizenFeedbackId,
      table.questionKey,
    ),
    check('chk_citizen_feedback_rating_scale', sql`${table.rating} BETWEEN 1 AND 10`),
  ],
);

export type CitizenFeedbackRating = typeof citizenFeedbackRating.$inferSelect;
export type NewCitizenFeedbackRating = typeof citizenFeedbackRating.$inferInsert;
