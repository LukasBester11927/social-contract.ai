import { USER_ROLES } from '@social-contracts/shared/api-types';
import { z } from 'zod';
import { municipalityCodesSchema } from '../admin/users.schemas';

/**
 * Request body validation for every auth endpoint.
 *
 * Password rules are length only, deliberately. NIST SP 800-63B advises
 * against composition rules (one upper, one digit, one symbol) because they
 * push people towards predictable substitutions without adding real entropy.
 * The maximum is not cosmetic: Argon2id cost scales with input length, so an
 * unbounded password is a cheap denial-of-service vector.
 */
const password = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters');

/**
 * Trim first, then validate. The order is not cosmetic.
 *
 * A Zod chain runs left to right, so `z.email().max().trim()` checks the raw
 * string and only trims whatever survives. `"tm@monkeyandriver.com "` was
 * rejected as an invalid address, over a trailing space nobody can see in the
 * input box. Pasting from a contact card and iOS autocomplete both add one.
 *
 * Lower-cased last, once it is known to be an address. `users_email_key` is a
 * unique index on `lower(email)`, so normalising here keeps the column and the
 * index telling the same story, and means a lookup never has to guess at case.
 */
const email = z
  .string()
  .trim()
  .pipe(z.email('Enter a valid email address').max(254))
  .transform((value) => value.toLowerCase());

const displayName = z.string().trim().max(120).optional();

/**
 * Login is lenient where registration is strict.
 *
 * `email` here would reject a typo before the credentials are ever checked,
 * and a 422 on the login form tells an attacker their guess was not even
 * worth a password check. Anything non-empty is accepted, normalised the same
 * way, and fails as a plain 401 alongside every other bad credential.
 */
export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required')
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
  // Checked by default in the UI, so an omitted flag means persistent.
  rememberMe: z.boolean().optional().default(true),
});

export const registerSchema = z.object({
  email,
  password,
  displayName,
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
});

export const logoutSchema = z.object({
  allDevices: z.boolean().optional().default(false),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: password,
});

/**
 * The address on the "Forgot password" form, held to the same rule as
 * everywhere else an address is typed.
 *
 * A malformed one is a 422, which says nothing about who has an account: it
 * would be refused just the same if every address in the world had one.
 */
export const forgotPasswordSchema = z.object({ email });

/**
 * A reset link's token and the password it is being spent on.
 *
 * The token is checked for shape, 32 hex-encoded bytes as
 * `password-reset.service` mints it, so a mangled paste is turned away
 * before it costs an Argon2 hash. The message is the one the service gives
 * for a token it does not recognise, so the two failures read the same.
 */
export const resetPasswordSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/, 'That reset link is invalid or has expired'),
  newPassword: password,
});

export const acceptInvitationSchema = z.object({
  password,
  displayName,
});

/**
 * The body an admin sends to invite somebody.
 *
 * `role` is optional and falls back to `user`, the same default the
 * column carries, so inviting an ordinary user needs nothing but an address.
 * Only an admin can reach the route that parses this, so accepting `admin`
 * here is not an escalation path: it is the only way an admin account gets
 * created at all.
 *
 * `municipalityCodes` defaults to empty rather than being required, because
 * the alternative is refusing to invite somebody until it is settled which
 * municipalities are theirs. An invitee with none lands on an empty picker
 * and an admin fills it in from the directory, which is the same screen and
 * the same control. It borrows the schema the directory's PATCH uses, so a
 * code that is accepted when the account is created is accepted when it is
 * edited.
 */
export const createInvitationSchema = z.object({
  email,
  role: z.enum(USER_ROLES).default('user'),
  municipalityCodes: municipalityCodesSchema.default([]),
});

/**
 * The raw token out of an invitation link, as a path parameter.
 *
 * Length and alphabet are checked rather than just non-emptiness. The token
 * is 32 hex-encoded bytes minted by `invitation.service`, so anything else is
 * a typo or a probe and can be turned away before it costs a query.
 */
export const invitationTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/, 'That invitation link is not valid'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type InvitationTokenInput = z.infer<typeof invitationTokenSchema>;
