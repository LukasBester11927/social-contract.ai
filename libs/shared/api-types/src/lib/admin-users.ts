import type { UserRole } from './auth';
import type { AssignedMunicipality } from './municipality-access';
import type { Page } from './pagination';

/**
 * A user as the admin list sees them.
 *
 * Wider than `AuthenticatedUser`, which is a person's view of themselves:
 * this adds `disabledAt` and `createdAt`, the two columns an administrator
 * actually acts on. `passwordHash` is absent here for the same reason it is
 * absent there, and the projection in `admin/users.service.ts` is written out
 * column by column so it stays that way.
 */
export interface AdminUserRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  /** Set means the account is suspended. Accounts are never deleted. */
  disabledAt: string | null;
  /** When the profiling form was completed, or null while it has not been. */
  onboardingCompletedAt: string | null;
  createdAt: string;
  /**
   * The municipalities this account has been assigned, in name order.
   *
   * What the account may actually open is this list for a `user` and the
   * whole register for an `admin`, which is a rule the API owns rather than
   * something encoded here: the stored assignments are reported as they are
   * whatever the role, so promoting somebody and demoting them again does not
   * quietly lose what they were given. `hasEveryMunicipality` is the answer
   * to the question a screen actually asks.
   */
  municipalities: AssignedMunicipality[];
  /**
   * Whether this account reaches every municipality regardless of the list
   * above, which is what being an admin means today.
   *
   * Sent rather than derived from `role` on four screens, so that widening or
   * narrowing the rule stays a change to the API alone.
   */
  hasEveryMunicipality: boolean;
}

export interface AdminUserListQuery {
  /** Roles, comma separated. Defaults to every role. */
  role?: string;
  /** `active` or `disabled`. Defaults to both. */
  status?: 'active' | 'disabled';
  /** Matches an email address or a display name, case insensitively. */
  search?: string;
  page?: number;
  pageSize?: number;
}

/**
 * What an admin may change about somebody else.
 *
 * Every field is optional and at least one is required. Deliberately short:
 * an address is a login identifier and a display name is the person's own, so
 * neither is an administrator's to rewrite. What is left is the three
 * decisions that are genuinely administrative: what someone may do, which
 * municipalities they may do it to, and whether they may still sign in at
 * all.
 */
export interface AdminUserUpdateRequest {
  role?: UserRole;
  /** True suspends the account, false restores it. */
  disabled?: boolean;
  /**
   * The municipalities this account may open, as demarcation codes.
   *
   * Sent whole rather than as additions and removals: the dialog holds the
   * complete set anyway, and a pair of add/remove lists would need a rule for
   * what an id in both means. An empty array is therefore meaningful and is
   * how every assignment is taken away, which is why it is distinguished from
   * the field being absent.
   */
  municipalityCodes?: string[];
}

export type AdminUserListResponse = Page<AdminUserRecord>;
