import type { UserRole } from './auth';
import type { AssignedMunicipality } from './municipality-access';
import type { Page } from './pagination';

/**
 * Where an invitation nobody has accepted yet stands.
 *
 * Accepted is not among them: an accepted invitation is a user, and the
 * directory already lists those. `expired` and `revoked` are both dead links,
 * kept apart because an admin reads "ran out" and "somebody took it back"
 * differently, and only the second was a decision.
 */
export const INVITATION_STATUSES = ['pending', 'expired', 'revoked'] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** What the directory prints for each status. */
export const INVITATION_STATUS_LABELS: Record<InvitationStatus, string> = {
  pending: 'Pending',
  expired: 'Expired',
  revoked: 'Revoked',
};

/**
 * An outstanding or lapsed invitation, as the directory's Invitations tab
 * lists it.
 *
 * Wider than `InvitationRecord`, which is what creating one answers with:
 * this adds the status, who sent it and when it was last sent. Still no
 * token, for the same reason.
 */
export interface AdminInvitationRecord {
  id: string;
  email: string;
  role: UserRole;
  status: InvitationStatus;
  /** What the account will be assigned the moment the link is accepted. */
  municipalities: AssignedMunicipality[];
  /**
   * Whether the account will reach every municipality whatever the list
   * above says, as `AdminUserRecord.hasEveryMunicipality` does for a user.
   */
  hasEveryMunicipality: boolean;
  /**
   * The display name of the admin who sent it, falling back to their address.
   * Null when that account has since gone, which the foreign key allows.
   */
  invitedBy: string | null;
  /** The first send. A resend does not move it. */
  createdAt: string;
  /** The most recent send, which is what `expiresAt` counts from. */
  lastSentAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface AdminInvitationListQuery {
  /** One status. Defaults to all three. */
  status?: InvitationStatus;
  /** Roles, comma separated. Defaults to every role. */
  role?: string;
  /** Matches the invited address, case insensitively. */
  search?: string;
  page?: number;
  pageSize?: number;
}

export type AdminInvitationListResponse = Page<AdminInvitationRecord>;
