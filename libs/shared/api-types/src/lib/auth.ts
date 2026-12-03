/**
 * Shapes that cross the web / api boundary for authentication. Kept here so
 * the Angular services and the Express handlers cannot drift apart.
 *
 * Timestamps are ISO-8601 strings, not Date objects: this file is consumed on
 * both sides of a JSON boundary and Date does not survive the round trip.
 */

import type { AssignedMunicipality } from './municipality-access';

/** Mirrors the `user_role` Postgres enum. Ordered least to most privileged. */
export const USER_ROLES = ['user', 'admin'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/**
 * What to call each role on screen.
 *
 * The stored value stays lower case, because it is a wire format and a
 * Postgres enum member; this is the only place that decides how it is
 * written for a person. Four screens render a role (the directory's filter
 * and its pill, the invite dialog and the edit dialog) and a fifth would
 * otherwise capitalise it a fifth way.
 */
export const USER_ROLE_LABELS: Record<UserRole, string> = {
  user: 'User',
  admin: 'Admin',
};

/** The caller's own profile. Never carries `passwordHash`. */
export interface AuthenticatedUser {
  id: string;
  /** The login identifier. Stored lower-cased and unique. */
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  /**
   * When the profiling form was completed, or null while it has not been.
   *
   * Carried on the session payload rather than fetched separately so the
   * route guard can decide from what login, register and refresh already
   * returned, with no extra round trip before the dashboard renders.
   */
  onboardingCompletedAt: string | null;
}

/**
 * Returned by login, refresh and invitation acceptance.
 *
 * The refresh token is deliberately absent: it travels only in the `sc_rt`
 * HttpOnly cookie, so browser JavaScript can never read it.
 */
export interface AuthTokenResponse {
  accessToken: string;
  /** Seconds until `accessToken` expires, so the client can refresh early. */
  expiresIn: number;
  user: AuthenticatedUser;
}

export interface LoginRequest {
  email: string;
  password: string;
  /**
   * Whether the refresh cookie should outlive the browser session. Defaults
   * to true; the login form's "Stay logged in" checkbox is what clears it.
   */
  rememberMe?: boolean;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName?: string;
}

export interface VerifyEmailRequest {
  /** The opaque token from the emailed link. */
  token: string;
}

export interface LogoutRequest {
  /** Revoke every refresh token for this user, not just the current one. */
  allDevices?: boolean;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ForgotPasswordRequest {
  email: string;
  /**
   * The reCAPTCHA widget's token. Single use, so asking again needs a fresh
   * tick. Empty only when `ClientConfig.recaptchaSiteKey` is null.
   */
  captchaToken: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface InvitationPreview {
  email: string;
  role: UserRole;
  /**
   * The municipalities waiting for this account, so the acceptance page can
   * say what is being handed over rather than only who is handing it.
   */
  municipalities: AssignedMunicipality[];
  invitedBy: string | null;
  expiresAt: string;
}

export interface AcceptInvitationRequest {
  password: string;
  displayName?: string;
}

export interface CreateInvitationRequest {
  email: string;
  /**
   * Defaults to `user`, which matches the column default. An admin may name
   * any role: creating another admin is the reason invitations exist, and
   * creating an ordinary user for someone who should not have to register
   * themselves is the same mechanism with a different word in it.
   */
  role?: UserRole;
  /**
   * The municipalities the new account may open, as demarcation codes.
   *
   * Carried on the invitation rather than assigned after the fact, so that an
   * invitee who accepts at midnight lands on a dashboard with something in it
   * rather than on an empty picker until somebody gets to their desk. Omitted
   * or empty means no assignment, which for a `user` is an empty picker: an
   * admin assigning nothing has to mean nothing, or there would be no way to
   * invite somebody ahead of deciding what they cover.
   */
  municipalityCodes?: string[];
}

/**
 * An invitation as the admin who created it sees it.
 *
 * The token is deliberately absent. It exists in one place, the emailed link,
 * so that an admin never holds the credential that sets someone else's
 * password.
 */
export interface InvitationRecord {
  id: string;
  email: string;
  role: UserRole;
  /** What the account will be assigned the moment the link is accepted. */
  municipalities: AssignedMunicipality[];
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
}

/**
 * Claims carried by the access JWT.
 *
 * `role` and `ver` are embedded to save a database read on every
 * authenticated request. The cost is that a role change, a disable or a
 * newly confirmed address does not take effect until the token expires, which
 * is why the access TTL is short and why refreshing re-reads the user.
 */
export interface AccessTokenClaims {
  /** `users.id`. */
  sub: string;
  role: UserRole;
  /**
   * Whether the address was confirmed when this token was signed.
   *
   * Carried for the same reason as `role`, and with the same trade: gating on
   * a claim costs no database read, but a token signed before verification
   * keeps saying so until it expires. Redeeming a verification link refreshes
   * the session, which is what closes that window in practice.
   */
  ver: boolean;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
}

/** Claims carried by the refresh JWT, which lives only in the cookie. */
export interface RefreshTokenClaims {
  /** `users.id`. */
  sub: string;
  /** `refresh_tokens.id`, so the row can be found without a table scan. */
  jti: string;
  /**
   * Whether the cookie carrying this token is persistent or dies with the
   * browser session. It rides in the signed token because rotation has to
   * re-set the cookie and has nothing else to learn the original choice from:
   * a cookie arrives as a bare name and value, with no `Max-Age` attached.
   * Absent on tokens issued before the flag existed, which read as persistent.
   */
  per?: boolean;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}
