import { z } from 'zod';

/**
 * A slug from the URL, for example `services` or `privacy-policy`.
 *
 * Lower-cased, so `/content/pages/Services` finds the same row as
 * `/content/pages/services`. The regex also keeps path traversal and encoded
 * separators out of a value that goes straight into a WHERE clause.
 */
export const contentPageParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, 'Not a valid page slug')
    .transform((value) => value.toLowerCase()),
});

export type ContentPageParamsInput = z.infer<typeof contentPageParamsSchema>;
