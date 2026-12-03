import { CITIZEN_FEEDBACK_QUESTIONS } from '@social-contracts/shared/api-types';
import { and, count, desc, eq, gt } from 'drizzle-orm';
import { env } from '../config/env';
import { db } from '../db/client';
import {
  citizenFeedback,
  citizenFeedbackRating,
  municipality,
  users,
} from '../db/schema';
import {
  NotFoundError,
  TooManyRequestsError,
  UnauthenticatedError,
} from '../errors/http-error';
import { mailer } from '../mail/mailer';
import {
  feedbackEmail,
  type FeedbackEmailInput,
} from '../mail/templates/feedback-email';
import type { CitizenFeedbackInput } from './feedback.schemas';

/**
 * Per account, not per IP: the route sits behind `requireVerified`, so there
 * is always an account to count against, and a shared office address would
 * otherwise have one colleague's feedback use up everybody else's.
 *
 * Ten an hour is room for somebody working through several municipalities in
 * one sitting, and still a ceiling on what a single account can drop in the
 * team's inbox.
 */
const LIMIT = { max: 10, windowMinutes: 60 } as const;

/**
 * How long an account waits before writing about the same municipality again.
 *
 * The hourly limit alone lets one account send ten near-identical rows about
 * one town in a minute, which is a double-click or a campaign rather than ten
 * opinions, and each of them drags that municipality's averages the same way.
 * Other municipalities stay open in the meantime.
 */
const REPEAT_COOLDOWN_MINUTES = 30;

/** A stored submission, with what the forwarded email needs to describe it. */
export type RecordedFeedback = FeedbackEmailInput;

/**
 * Refuse a submission when this account is over the hourly limit.
 *
 * Counted against `citizen_feedback` itself through
 * `idx_citizen_feedback_user`, the same trick `contact.service.ts` uses: the
 * rows are already the record of who sent what when.
 *
 * @throws TooManyRequestsError With a `Retry-After` of the whole window.
 */
async function assertNotFlooding(userId: string): Promise<void> {
  const since = new Date(Date.now() - LIMIT.windowMinutes * 60_000);

  const [row] = await db
    .select({ total: count() })
    .from(citizenFeedback)
    .where(
      and(eq(citizenFeedback.userId, userId), gt(citizenFeedback.createdAt, since)),
    );

  if ((row?.total ?? 0) < LIMIT.max) {
    return;
  }

  throw new TooManyRequestsError(
    'You have sent a lot of feedback in the last hour. Please try again later.',
    LIMIT.windowMinutes * 60,
  );
}

/**
 * Refuse a second submission from this account about this municipality inside
 * {@link REPEAT_COOLDOWN_MINUTES}.
 *
 * Reads the newest earlier submission rather than counting, so `Retry-After`
 * is the time actually left rather than the whole window. Served by
 * `idx_citizen_feedback_user`, which is already ordered newest first.
 *
 * @throws TooManyRequestsError With a `Retry-After` of the seconds remaining.
 */
async function assertNotRepeating(
  userId: string,
  municipalityId: string,
): Promise<void> {
  const windowMs = REPEAT_COOLDOWN_MINUTES * 60_000;

  const [latest] = await db
    .select({ createdAt: citizenFeedback.createdAt })
    .from(citizenFeedback)
    .where(
      and(
        eq(citizenFeedback.userId, userId),
        eq(citizenFeedback.municipalityId, municipalityId),
        gt(citizenFeedback.createdAt, new Date(Date.now() - windowMs)),
      ),
    )
    .orderBy(desc(citizenFeedback.createdAt))
    .limit(1);

  if (!latest) {
    return;
  }

  const remainingMs = latest.createdAt.getTime() + windowMs - Date.now();
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  throw new TooManyRequestsError(
    `You have already sent feedback about this municipality recently. Please try again in ${remainingMinutes} ${remainingMinutes === 1 ? 'minute' : 'minutes'}.`,
    Math.max(1, Math.ceil(remainingMs / 1000)),
  );
}

/**
 * Store one piece of feedback about a municipality, with its ratings.
 *
 * The municipality comes from the `:code` the form posted to and nowhere
 * else, and it is resolved to an id here once. That id is the only thing that
 * ties the submission to a place, so it cannot be mixed up with another town
 * later on.
 *
 * Only a published municipality takes feedback, matching what the picker
 * offers. An unpublished one is a 404 rather than a 422, because the code is
 * in the path and there is no field for the author to correct.
 *
 * The feedback row and its ratings go in one transaction. Feedback with only
 * some of its ratings would drag a municipality's average towards whichever
 * questions happened to be written before the failure.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @returns The stored row with the municipality, author and question prompts
 *   filled in, ready for {@link forwardFeedback}.
 * @throws TooManyRequestsError When the account is over the hourly limit, or
 *   wrote about this municipality less than half an hour ago.
 * @throws NotFoundError When no published municipality has that code.
 * @throws UnauthenticatedError When the token names an account that no
 *   longer exists, which a verified token outliving its row can do.
 */
export async function recordFeedback(
  userId: string,
  code: string,
  input: CitizenFeedbackInput,
): Promise<RecordedFeedback> {
  await assertNotFlooding(userId);

  const [place] = await db
    .select({
      id: municipality.id,
      code: municipality.demarcationCode,
      name: municipality.name,
    })
    .from(municipality)
    .where(
      and(eq(municipality.demarcationCode, code), eq(municipality.isPublished, true)),
    )
    .limit(1);

  if (!place) {
    throw new NotFoundError(`No municipality with code ${code}`);
  }

  await assertNotRepeating(userId, place.id);

  const [author] = await db
    .select({ email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!author) {
    throw new UnauthenticatedError();
  }

  // Walked in question order, not the order the keys arrived in, so the
  // email lists them the way the form asked them. The schema has already
  // held every rating to the scale, so each finds its label.
  const ratings = CITIZEN_FEEDBACK_QUESTIONS.map((question) => {
    const rating = input.ratings[question.key];
    return {
      key: question.key,
      prompt: question.prompt,
      rating,
      answer:
        question.options.find((option) => option.value === rating)?.label ??
        String(rating),
    };
  });

  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(citizenFeedback)
      .values({
        municipalityId: place.id,
        userId,
        neighbourhood: input.neighbourhood,
        occupation: input.occupation,
        message: input.message ?? null,
      })
      .returning({ id: citizenFeedback.id, createdAt: citizenFeedback.createdAt });

    await tx.insert(citizenFeedbackRating).values(
      ratings.map(({ key, rating }) => ({
        citizenFeedbackId: inserted.id,
        questionKey: key,
        rating,
      })),
    );

    return inserted;
  });

  return {
    id: row.id,
    createdAt: row.createdAt,
    municipality: { code: place.code, name: place.name },
    author,
    neighbourhood: input.neighbourhood,
    occupation: input.occupation,
    ratings: ratings.map(({ prompt, answer }) => ({ prompt, answer })),
    message: input.message ?? null,
  };
}

/**
 * Mail a stored submission to `CITIZEN_FEEDBACK_EMAIL`, and stamp
 * `emailed_at` once the relay has taken it.
 *
 * Separate from {@link recordFeedback} so the route can keep the two
 * outcomes apart. The author's feedback is safe the moment the row exists; a
 * relay that is down afterwards is ours to deal with, and failing the request
 * then would only invite them to send it a second time.
 *
 * @returns False when no address is configured, so nothing was sent. True
 *   once the message has been handed to the relay.
 * @throws Error Whatever the mailer throws when the send fails. `emailed_at`
 *   stays null in that case.
 */
export async function forwardFeedback(feedback: RecordedFeedback): Promise<boolean> {
  const to = env().CITIZEN_FEEDBACK_EMAIL;
  if (!to) {
    return false;
  }

  await mailer().send(feedbackEmail(to, feedback));

  await db
    .update(citizenFeedback)
    .set({ emailedAt: new Date() })
    .where(eq(citizenFeedback.id, feedback.id));

  return true;
}
