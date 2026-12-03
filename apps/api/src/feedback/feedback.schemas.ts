import {
  CITIZEN_FEEDBACK_QUESTIONS,
  CITIZEN_FEEDBACK_SCALE as SCALE,
  CITIZEN_FEEDBACK_LIMITS as LIMITS,
  type CitizenFeedbackQuestionKey,
} from '@social-contracts/shared/api-types';
import { z } from 'zod';

/**
 * A one-line answer with every run of whitespace collapsed to one space.
 *
 * The neighbourhood becomes part of the forwarded email's Subject header, and
 * a line break pasted into the box would otherwise arrive as a header that
 * folds oddly or, with a less careful transport than nodemailer, as a second
 * header. The occupation gets the same treatment so the two read alike.
 */
function singleLine(min: number, max: number, message: string) {
  return z
    .string()
    .transform((value) => value.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(min, message).max(max));
}

const rating = z
  .number({ error: 'Please choose a rating' })
  .int()
  .min(SCALE.min)
  .max(SCALE.max);

/**
 * One entry per question, all required, and strict so a key that is not in
 * `CITIZEN_FEEDBACK_QUESTIONS` is a 422 rather than a row nobody can read.
 */
const ratingsSchema = z.strictObject(
  Object.fromEntries(CITIZEN_FEEDBACK_QUESTIONS.map((q) => [q.key, rating])) as Record<
    CitizenFeedbackQuestionKey,
    typeof rating
  >,
);

/**
 * The body of `POST /municipalities/:code/feedback`.
 *
 * A blank or whitespace-only message comes out as undefined, so the column
 * holds null rather than an empty string that looks like something was said.
 */
export const citizenFeedbackSchema = z.object({
  neighbourhood: singleLine(
    LIMITS.neighbourhoodMin,
    LIMITS.neighbourhoodMax,
    'Please tell us which neighbourhood you live in',
  ),
  occupation: singleLine(
    LIMITS.occupationMin,
    LIMITS.occupationMax,
    'Please tell us what you do for a living',
  ),
  ratings: ratingsSchema,
  message: z
    .string()
    .trim()
    .max(LIMITS.messageMax)
    .optional()
    .transform((value) => value || undefined),
});

export type CitizenFeedbackInput = z.infer<typeof citizenFeedbackSchema>;
