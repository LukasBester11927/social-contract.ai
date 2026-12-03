import { index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { municipality } from './municipality';
import { users } from './users';

/**
 * One signed-in account's feedback about one municipality: where in it they
 * live, what they do, how they rate it, and anything else they want to say.
 *
 * Not the `citizen_survey_*` tables, which are the anonymous public survey
 * with its own email verification and POPIA consent, and which nothing writes
 * to yet. This is the dashboard's form, and it is also forwarded by email to
 * `CITIZEN_FEEDBACK_EMAIL`. The ratings are rows in
 * `citizen_feedback_rating`, one per question.
 *
 * `municipality_id` is what keeps a submission about Cape Town from ever being
 * counted against Kouga. It is required, it is set once from the `:code` the
 * form posted to, and nothing updates it afterwards. It restricts rather than
 * cascades: feedback is what somebody said about a place, and dropping a
 * municipality should not quietly take every word said about it along.
 * `user_id` cascades, because it is the author's personal data and goes with
 * their account.
 *
 * `neighbourhood` and `occupation` are free text. There is no list of suburbs
 * for 257 municipalities to offer, and a job is not a dropdown answer. Rows
 * written before the form asked for them hold an empty string (see
 * `0014_citizen_feedback_ratings.sql`); the schema refuses one from now on.
 *
 * The row is written before the mail is sent and is the record either way.
 * `emailed_at` is stamped only once the relay has accepted the message, so a
 * null there means it never went: the address was not configured, or the
 * send failed. That is the list to resend from.
 */
export const citizenFeedback = pgTable(
  'citizen_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    municipalityId: uuid('municipality_id')
      .notNull()
      .references(() => municipality.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    neighbourhood: varchar('neighbourhood', { length: 120 }).notNull(),
    occupation: varchar('occupation', { length: 120 }).notNull(),
    /** The optional comment. Null when the author left it blank. */
    message: text('message'),
    emailedAt: timestamp('emailed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_citizen_feedback_municipality').on(
      table.municipalityId,
      table.createdAt.desc(),
    ),
    // What the per-account limiter in `feedback.service.ts` counts against.
    index('idx_citizen_feedback_user').on(table.userId, table.createdAt.desc()),
  ],
);

export type CitizenFeedback = typeof citizenFeedback.$inferSelect;
export type NewCitizenFeedback = typeof citizenFeedback.$inferInsert;
