import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PUBLICATION_CATEGORY_CODES,
} from '@social-contracts/shared/api-types';
import { z } from 'zod';

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1, 'Provide at least one value'));

export const publicationListSchema = z.object({
  search: z.string().trim().min(2).max(100).optional(),
  type: csv.optional(),
  // Single valued, unlike `type`: the rail is a list of links where one is
  // current, so a second code could only arrive by hand-editing the URL.
  category: z.enum(PUBLICATION_CATEGORY_CODES as [string, ...string[]]).optional(),
  scope: z.string().trim().min(1).max(160).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export type PublicationListInput = z.infer<typeof publicationListSchema>;

/**
 * The slug in `/publications/:slug/download`.
 *
 * Bounded and character-checked before it reaches a query. `publication.slug`
 * is varchar(160), and a slug is written by an editor, so anything outside
 * these characters is not a slug that exists.
 */
export const publicationSlugSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Not a publication slug'),
});

export type PublicationSlugInput = z.infer<typeof publicationSlugSchema>;
