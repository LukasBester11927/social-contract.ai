import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@social-contracts/shared/api-types';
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

export const enquiryListSchema = z.object({
  status: csv.optional(),
  search: z.string().trim().min(2).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export const enquiryIdSchema = z.object({
  id: z.uuid('Not a valid enquiry id'),
});

/**
 * The only field an admin may change.
 *
 * `responded_by_user_id` and `responded_at` are set by the server from the
 * token, never accepted from the client. Letting a caller name who answered
 * an enquiry would make the audit trail worthless.
 */
export const enquiryUpdateSchema = z.object({
  status: z.enum(['new', 'read', 'responded', 'archived']),
});

export type EnquiryListInput = z.infer<typeof enquiryListSchema>;
export type EnquiryUpdateInput = z.infer<typeof enquiryUpdateSchema>;
