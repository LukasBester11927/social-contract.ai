import { z } from 'zod';

/**
 * Zod pieces for reading a `multipart/form-data` body.
 *
 * Multipart has no null, no undefined and no numbers: every field arrives as
 * a string, and a form that leaves a field empty still sends the key with an
 * empty value. Each helper below turns one of those facts into something the
 * rest of a schema can treat normally.
 *
 * One module rather than a copy per endpoint. The publication upload had all
 * of this to itself until the municipality form needed the same rules, and
 * two copies is how one of them comes to read `""` as "unchanged" while the
 * other reads it as "clear this".
 */

/**
 * Trim a form field, and turn the empty one into `whenBlank`.
 *
 * Collapsing the empty string here is what lets `.optional()` mean "not sent"
 * everywhere else, instead of every field having to special-case `''`.
 *
 * @param whenBlank What an empty field means for this parameter: undefined
 *   for one that can only be set, null for one that can be cleared.
 */
function form<T extends z.ZodTypeAny>(schema: T, whenBlank: null | undefined) {
  return z.preprocess((value) => {
    if (typeof value !== 'string') {
      return value;
    }

    const trimmed = value.trim();
    return trimmed === '' ? whenBlank : trimmed;
  }, schema);
}

/** A field that is absent, or a value. Blank counts as absent. */
export function optionalText<T extends z.ZodTypeAny>(schema: T) {
  return form(schema.optional(), undefined);
}

/**
 * A field that is absent, a value, or deliberately cleared.
 *
 * The empty string survives as a null rather than as "not sent": `abstract=`
 * on a PATCH means "remove the abstract", which a client otherwise has no way
 * to say over a form encoding.
 */
export function clearableText<T extends z.ZodTypeAny>(schema: T) {
  return form(schema.nullable().optional(), null);
}

/**
 * `"true"`, `"false"`, `"1"`, `"0"`, and a real boolean.
 *
 * The string forms are what a checkbox sends, because every multipart field
 * is a string. `z.coerce.boolean()` is not usable for them: it is
 * `Boolean(value)`, so `"false"` coerces to true, which is the wrong answer
 * in the one case anybody would test.
 *
 * The boolean form is accepted because `express.json()` and
 * `express.urlencoded()` are mounted app-wide, so a request with no file
 * reaches here as JSON perfectly happily. Refusing `{"isPublished": true}`
 * with "expected one of 0|1|true|false" is a 422 that reads like a bug in the
 * client and is not.
 */
export const formBoolean = z.union([
  z.boolean(),
  z
    .enum(['true', 'false', '1', '0'])
    .transform((value) => value === 'true' || value === '1'),
]);

/**
 * ISO `YYYY-MM-DD`, which is what a `date` column round-trips as.
 *
 * Checked against the calendar rather than with `Date.parse`, which accepts
 * `2026-02-30` as the second of March. Postgres refuses that date, so it got
 * through here and came back as a 500 from the insert.
 */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }, 'Not a real date');

/**
 * The two dates an upload says its readings cover, both inclusive.
 *
 * The end must fall after the start, which is `chk_reporting_period_range`
 * restated so that the mistake is a 422 on the field rather than a 500 out of
 * the insert. Comparing the strings is correct for ISO dates.
 */
export const periodRange = z
  .object({ periodStart: isoDate, periodEnd: isoDate })
  .refine((value) => value.periodEnd > value.periodStart, {
    path: ['periodEnd'],
    message: 'The end date has to be after the start date',
  });

/**
 * A number that may arrive as a string, and may be cleared.
 *
 * `z.coerce.number()` cannot stand in for this: it is `Number(value)`, and
 * `Number('')` is 0. A population field left blank would quietly record a
 * municipality with no people in it rather than one whose population is not
 * known.
 *
 * @param schema The numeric rules, for example `z.number().int().min(0)`.
 */
export function clearableNumber<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => {
    if (value === null) {
      return null;
    }

    if (typeof value !== 'string') {
      return value;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
      return null;
    }

    // Left as the original string when it is not a number at all, so the
    // failure is the schema's own "expected number, received string" against
    // the right field rather than a NaN that reads as a server bug.
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? trimmed : parsed;
  }, schema.nullable().optional());
}
