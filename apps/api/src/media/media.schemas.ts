import { MEDIA_FOLDERS, type MediaFolder } from '@social-contracts/shared/api-types';
import { z } from 'zod';

/**
 * Folders whose contents must never be served unsigned.
 *
 * `imports` holds the spreadsheets municipal data was read from and
 * `invoices` holds people's billing details. Filed public, either would sit
 * under `public/` where a bucket policy serves it to anybody with the URL.
 */
const PRIVATE_ONLY_FOLDERS: ReadonlySet<MediaFolder> = new Set(['imports', 'invoices']);

/**
 * The fields that travel alongside an uploaded file.
 *
 * Everything arrives as a string: this is `multipart/form-data`, not JSON, so
 * there are no booleans or numbers to parse and nothing here coerces any.
 *
 * `visibility` defaults to private, which is the direction a mistake should
 * fall in. An image that should have been public renders as a signed URL and
 * still works; a report that should have been private and was filed under the
 * public prefix is readable by anyone who is handed the URL, and re-filing it
 * means a new key.
 */
export const mediaUploadSchema = z
  .object({
    folder: z.enum(MEDIA_FOLDERS),
    visibility: z.enum(['public', 'private']).default('private'),
    altText: z.string().trim().min(1).max(255).optional(),
  })
  .refine(
    (input) =>
      input.visibility === 'private' || !PRIVATE_ONLY_FOLDERS.has(input.folder),
    { path: ['visibility'], message: 'Files in this folder are always private' },
  );

export type MediaUploadInput = z.infer<typeof mediaUploadSchema>;

/** The id in `/admin/media/:id`. */
export const mediaIdSchema = z.object({
  id: z.uuid(),
});
