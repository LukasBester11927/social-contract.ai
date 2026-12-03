/**
 * Field limits for the citizen feedback form.
 *
 * Shared so the Angular validators and `citizenFeedbackSchema` on the API
 * read the same numbers. A browser that allowed 6000 characters against a
 * server that took 5000 would let somebody write the whole thing and then
 * refuse it.
 */
export const CITIZEN_FEEDBACK_LIMITS = {
  neighbourhoodMin: 2,
  neighbourhoodMax: 120,
  occupationMin: 2,
  occupationMax: 120,
  messageMax: 5000,
} as const;

/**
 * The ends of the scale every rating question is answered on.
 *
 * Five points, worst to best, so a higher stored number is always the better
 * answer whichever wording the question puts on it. That keeps an average per
 * question per municipality meaningful without knowing which labels it used.
 */
export const CITIZEN_FEEDBACK_SCALE = { min: 1, max: 5 } as const;

/** A labelled point on {@link CITIZEN_FEEDBACK_SCALE}. */
export interface CitizenFeedbackOption {
  value: number;
  label: string;
}

/** Best first, which is the order the form shows them in. */
const CONDITION_OPTIONS: readonly CitizenFeedbackOption[] = [
  { value: 5, label: 'Excellent' },
  { value: 4, label: 'Good' },
  { value: 3, label: 'Fair' },
  { value: 2, label: 'Poor' },
  { value: 1, label: 'Very poor' },
];

/** Best first, which is the order the form shows them in. */
const RELIABILITY_OPTIONS: readonly CitizenFeedbackOption[] = [
  { value: 5, label: 'Very reliable' },
  { value: 4, label: 'Mostly reliable' },
  { value: 3, label: 'Sometimes unreliable' },
  { value: 2, label: 'Frequently unreliable' },
  { value: 1, label: 'Very unreliable' },
];

/**
 * The rating questions, in the order the form asks them, each with the
 * labelled answers it offers.
 *
 * Constants for the same reason the onboarding lists are: rewording one is a
 * code change and never a migration. The `key` is what is stored in
 * `citizen_feedback_rating.question_key`, so it must not change once answers
 * exist against it, or last month's "water_supply" and this month's stop
 * being the same question. Reword the `prompt` or a `label` freely; retire a
 * question by removing it, and its old answers stay behind under the old key.
 *
 * The five 1-to-10 questions this replaced (`quality_of_life`,
 * `service_delivery`, `safety`, `local_economy`, `trust_in_council`) were
 * retired that way, so rows under those keys can hold values up to 10. Do
 * not reuse any of those keys for a question on this scale.
 */
export const CITIZEN_FEEDBACK_QUESTIONS = [
  {
    key: 'infrastructure_condition',
    prompt:
      'How would you rate the condition and maintenance of roads, pavements, streetlights and street signs in your neighbourhood?',
    options: CONDITION_OPTIONS,
  },
  {
    key: 'cleanliness',
    prompt:
      'How would you rate the cleanliness of your neighbourhood and public spaces?',
    options: CONDITION_OPTIONS,
  },
  {
    key: 'water_reliability',
    prompt: 'How reliable is the water supply in your neighbourhood?',
    options: RELIABILITY_OPTIONS,
  },
  {
    key: 'electricity_reliability',
    prompt:
      'How reliable is the electricity supply and public lighting in your neighbourhood?',
    options: RELIABILITY_OPTIONS,
  },
] as const;

export type CitizenFeedbackQuestionKey =
  (typeof CITIZEN_FEEDBACK_QUESTIONS)[number]['key'];

/**
 * What `POST /municipalities/:code/feedback` takes.
 *
 * The municipality is the `:code` in the path and the author is the signed-in
 * account, so neither appears here: a body that named either would be one the
 * API had to decide whether to believe. The form still asks for the
 * municipality first; it is simply sent as the path rather than as a field.
 *
 * `ratings` must answer every question in {@link CITIZEN_FEEDBACK_QUESTIONS},
 * each the `value` of one of that question's `options`. `message` is optional
 * and may be empty.
 */
export interface CitizenFeedbackRequest {
  neighbourhood: string;
  occupation: string;
  ratings: Record<CitizenFeedbackQuestionKey, number>;
  message?: string;
  /** As on `ContactEnquiryRequest`: single use, empty only with no site key. */
  captchaToken: string;
}

/**
 * A reference the author can quote. Says nothing about whether the email
 * went: the row is the record, and a relay that is down is not something the
 * author can do anything about.
 */
export interface CitizenFeedbackResponse {
  id: string;
  createdAt: string;
}
