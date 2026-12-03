import {
  DEFAULT_PAGE_SIZE,
  INVITATION_STATUSES,
  MAX_PAGE_SIZE,
  USER_ROLES,
} from '@social-contracts/shared/api-types';
import { z } from 'zod';

/** `?role=user,admin` into `['user', 'admin']`, rejecting anything else. */
const roles = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(USER_ROLES)).min(1, 'Provide at least one role'));

/**
 * Filters and paging for the user list.
 *
 * `status` defaults to neither value, so both active and disabled accounts
 * are listed. Unlike an archived enquiry, a suspended user is exactly what an
 * administrator opens this screen to find.
 */
export const userListSchema = z.object({
  role: roles.optional(),
  status: z.enum(['active', 'disabled']).optional(),
  search: z.string().trim().min(2).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export const userIdSchema = z.object({
  id: z.uuid('Not a valid user id'),
});

/**
 * Filters and paging for the Invitations tab: the user list's, with the
 * invitation's own statuses in place of active and disabled.
 *
 * No status means all three, which is what the tab opens on: a pending
 * invitation and the expired one an admin is about to resend are equally what
 * it is opened to find.
 */
export const invitationListSchema = userListSchema.extend({
  status: z.enum(INVITATION_STATUSES).optional(),
});

/** The `:id` of an invitation row action. Its id, never its token. */
export const invitationIdSchema = z.object({
  id: z.uuid('Not a valid invitation id'),
});

/**
 * The municipalities an account may open, as demarcation codes.
 *
 * Upper-cased and de-duplicated here rather than in the service, exactly as
 * `municipalityCodeSchema` upper-cases the one in a path: the column is upper
 * case, so `cpt` and `CPT` naming the same municipality is a question the
 * schema settles once. De-duplicating matters for a second reason, which is
 * that `resolveMunicipalityIds` compares the count it asked for against the
 * count it found, and a repeated code would make a valid request look like a
 * missing municipality.
 *
 * An empty array is allowed and means exactly what it says: take every
 * assignment away. That is the only way to do it, so refusing it would leave
 * an access grant nothing could undo.
 *
 * Exported because the invitation schema takes the same list. Two copies of
 * this would eventually accept a code on one route that the other refuses.
 */
export const municipalityCodesSchema = z
  .array(
    z
      .string()
      .trim()
      .min(2)
      .max(10)
      .regex(/^[A-Za-z0-9]+$/, 'Not a valid demarcation code')
      .transform((value) => value.toUpperCase()),
  )
  .max(1000, 'That is more municipalities than the register holds')
  .transform((codes) => [...new Set(codes)]);

/**
 * The three things an admin may change about somebody else.
 *
 * An empty body is refused rather than treated as a no-op: a PATCH that
 * silently does nothing and answers 200 is how a client with a typo in its
 * field name goes unnoticed. Which is also why `municipalityCodes` is tested
 * for being present rather than for being non-empty: `[]` is a real change
 * and the only way to withdraw every assignment.
 */
export const userUpdateSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    disabled: z.boolean().optional(),
    municipalityCodes: municipalityCodesSchema.optional(),
  })
  .refine(
    (value) =>
      value.role !== undefined ||
      value.disabled !== undefined ||
      value.municipalityCodes !== undefined,
    'Give a role, a disabled flag, a list of municipalities, or any of them',
  );

export type UserListInput = z.infer<typeof userListSchema>;
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;
export type InvitationListInput = z.infer<typeof invitationListSchema>;
