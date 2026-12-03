import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PUBLICATION_CATEGORY_CODES,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPE_CODES,
} from '@social-contracts/shared/api-types';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { periodLabel } from '../validation/period-label';
import {
  clearableText,
  formBoolean,
  isoDate,
  optionalText,
} from '../validation/form-fields';
import { slugify } from '../validation/slug';

const categories = PUBLICATION_CATEGORY_CODES as [string, ...string[]];
const types = PUBLICATION_TYPE_CODES as [string, ...string[]];

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1, 'Provide at least one value'));

/**
 * Filters and paging for the management list.
 *
 * `status` defaults to every status rather than to `published`. The whole
 * reason this list exists alongside the public one is the drafts, and a
 * default that hid them would make the screen useless for the job it is for.
 */
export const adminPublicationListSchema = z.object({
  search: z.string().trim().min(2).max(100).optional(),
  status: csv.pipe(z.array(z.enum(PUBLICATION_STATUSES)).min(1)).optional(),
  type: csv.pipe(z.array(z.enum(types)).min(1)).optional(),
  category: z.enum(categories).optional(),
  scope: z.string().trim().min(1).max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export const publicationIdSchema = z.object({
  id: z.uuid('Not a valid publication id'),
});

/** Characters in the suffix, plus the hyphen joining it to the title. */
const SUFFIX_LENGTH = 6;
const SLUG_MAX_LENGTH = 160;

/**
 * The slug a new publication gets: its title, plus a short random suffix.
 *
 * Always derived, never given. An editor who had to invent a slug was being
 * asked to care about a URL fragment, and two documents that honestly share a
 * title ("Audit Outcomes") would collide and be refused, which reads as the
 * second one being rejected for no reason.
 *
 * The suffix is what makes the column's unique index a formality rather than
 * something a person has to work around. It is random rather than a counter
 * because a counter needs a read of the existing rows to work out the next
 * number, and two requests arriving together would both read the same one.
 *
 * Not recomputed when a title changes. A slug is part of the public URL, and
 * a link already handed out has to keep working.
 *
 * @param title The document title, already trimmed.
 * @returns At most 160 characters, matching the column. Falls back to
 *   `publication-<suffix>` for a title with no letters or digits in it at all,
 *   so there is no way for this to come back empty.
 */
export function publicationSlug(title: string): string {
  const suffix = randomBytes(SUFFIX_LENGTH)
    .toString('base64url')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, SUFFIX_LENGTH);

  const base = slugify(title, SLUG_MAX_LENGTH - suffix.length - 1);

  return `${base || 'publication'}-${suffix}`;
}

/**
 * The shared body of a create and an update.
 *
 * Every field is a string on the wire. `publicationType`, `category` and
 * `status` are validated against the same lists the check constraints use, so
 * a bad value is a 422 naming the field rather than a 500 from Postgres.
 */
const publicationFields = {
  title: optionalText(z.string().min(3).max(250)),
  abstract: clearableText(z.string().max(5000)),
  publicationType: optionalText(z.enum(types)),
  category: clearableText(z.enum(categories)),
  publishedOn: clearableText(isoDate),
  status: optionalText(z.enum(PUBLICATION_STATUSES)),
  requiresPurchase: formBoolean.optional(),
  /** `reporting_period.label`, resolved to an id by the service. */
  year: clearableText(periodLabel),
  /** `index_scope.slug`, resolved to an id by the service. */
  scope: clearableText(z.string().max(160)),
};

/**
 * Creating a document.
 *
 * `title` is the only required field. Everything else has a default that is
 * safe to publish nothing on: `draft` status, `report` type, no theme, not
 * paywalled.
 *
 * Publishing at creation time needs `publishedOn` as well, because
 * `chk_publication_published` refuses a live document with no date. Catching
 * it here means the editor gets "Give a publication date" against the field
 * rather than a 500 out of the constraint.
 */
export const publicationCreateSchema = z
  .object({
    ...publicationFields,
    title: z.string().trim().min(3).max(250),
    publicationType: optionalText(z.enum(types)).default('report'),
    status: optionalText(z.enum(PUBLICATION_STATUSES)).default('draft'),
    requiresPurchase: formBoolean.optional().default(false),
  })
  .refine((value) => value.status !== 'published' || Boolean(value.publishedOn), {
    path: ['publishedOn'],
    message: 'Give a publication date when publishing',
  });

/**
 * Changing a document.
 *
 * At least one field or a replacement file is required, and the file is not
 * visible to Zod, so the route checks the two together rather than this
 * schema refusing an upload-only PATCH.
 *
 * There is no cross-field check on `status: 'published'` here the way there
 * is on create. The date may already be stored, so whether the pair is
 * complete is only knowable against the existing row, and the service does it
 * there.
 */
export const publicationUpdateSchema = z.object({
  ...publicationFields,
  /**
   * Remove the cover art, leaving the document without one.
   *
   * Only here, not on create, where there is nothing to clear. It is a flag
   * rather than an empty value because the cover arrives as a file part, and
   * a file part has no empty form the way a text field does. Sending a new
   * image wins over it, so a request carrying both is a replacement rather
   * than a puzzle.
   */
  clearCover: formBoolean.optional(),
});

export type AdminPublicationListInput = z.infer<typeof adminPublicationListSchema>;
export type PublicationCreateInput = z.infer<typeof publicationCreateSchema>;
export type PublicationUpdateInput = z.infer<typeof publicationUpdateSchema>;
