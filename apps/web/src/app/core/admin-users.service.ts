import { HttpClient, httpResource, type HttpResourceRef } from '@angular/common/http';
import { Injectable, inject, type Signal } from '@angular/core';
import type {
  AdminInvitationListResponse,
  AdminInvitationRecord,
  AdminUserListResponse,
  AdminUserRecord,
  AdminUserUpdateRequest,
  CreateInvitationRequest,
  InvitationRecord,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import {
  adminInvitationListUrl,
  type AdminInvitationFilter,
} from '../features/admin/users/admin-invitation-query';
import {
  adminUserListUrl,
  type AdminUserFilter,
} from '../features/admin/users/admin-user-query';

/**
 * The admin-only user directory: `GET /admin/users`, `PATCH /admin/users/:id`,
 * and the invitations that stand in for creating one, with their list,
 * resend and revoke.
 *
 * Every method here needs the `admin` role, which the API checks on each call
 * from the token's `role` claim. `adminGuard` only keeps the screen out of
 * sight.
 */
@Injectable({ providedIn: 'root' })
export class AdminUsersService {
  private readonly http = inject(HttpClient);

  /**
   * An empty first page, so the table can read `items()` and `meta()` before
   * the first response lands without a null check on every line.
   */
  private static readonly empty: AdminUserListResponse = {
    items: [],
    meta: { page: 1, pageSize: 0, totalItems: 0, totalPages: 1 },
  };

  private static readonly emptyInvitations: AdminInvitationListResponse = {
    items: [],
    meta: { page: 1, pageSize: 0, totalItems: 0, totalPages: 1 },
  };

  /**
   * One page of the directory, refetched whenever `filter` changes.
   *
   * @param filter Read inside the request computation, so callers pass the
   *   signal itself rather than its value. Null fetches nothing, which is how
   *   the screen keeps this tab quiet while the Invitations tab is showing.
   * @returns A resource whose value is an empty page until the first response.
   */
  list(
    filter: Signal<AdminUserFilter | null>,
  ): HttpResourceRef<AdminUserListResponse | undefined> {
    return httpResource<AdminUserListResponse>(
      () => {
        const value = filter();
        return value ? adminUserListUrl(value) : undefined;
      },
      { defaultValue: AdminUsersService.empty },
    );
  }

  /**
   * One page of the invitations nobody has accepted, refetched whenever
   * `filter` changes.
   *
   * @returns A resource whose value is an empty page until the first response,
   *   and stays one when every invitation has been accepted.
   */
  invitations(
    filter: Signal<AdminInvitationFilter>,
  ): HttpResourceRef<AdminInvitationListResponse | undefined> {
    return httpResource<AdminInvitationListResponse>(
      () => adminInvitationListUrl(filter()),
      { defaultValue: AdminUsersService.emptyInvitations },
    );
  }

  /**
   * Mail an invitation again, with a fresh link good for the full term. The
   * link sent before it stops working, and a revoked invitation is put back.
   *
   * @throws HttpErrorResponse 409 when it was accepted, the address has an
   *   account, or a newer invitation replaced it; 500 when the mail could not
   *   be sent, in which case the old link is already dead and another resend
   *   is the retry.
   */
  async resendInvitation(id: string): Promise<AdminInvitationRecord> {
    return firstValueFrom(
      this.http.post<AdminInvitationRecord>(`/admin/invitations/${id}/resend`, {}),
    );
  }

  /**
   * Withdraw a pending invitation so its link stops working. The invitee is
   * not told.
   *
   * @throws HttpErrorResponse 409 when it was accepted, revoked already or has
   *   expired.
   */
  async revokeInvitation(id: string): Promise<AdminInvitationRecord> {
    return firstValueFrom(
      this.http.post<AdminInvitationRecord>(`/admin/invitations/${id}/revoke`, {}),
    );
  }

  /**
   * Change somebody's role, suspend them or restore them.
   *
   * There is no delete to pair with this. `users.disabled_at` is what
   * "removed" means in this API, so that stopping an account does not take
   * the audit trail that references it away; `disabled: true` is the whole of
   * it.
   *
   * @param id The user's id, not their address.
   * @throws HttpErrorResponse 403 when an admin aims either change at their
   *   own account, which the API refuses so that the last admin cannot be
   *   demoted or suspended by accident.
   */
  async update(id: string, changes: AdminUserUpdateRequest): Promise<AdminUserRecord> {
    return firstValueFrom(
      this.http.patch<AdminUserRecord>(`/admin/users/${id}`, changes),
    );
  }

  /**
   * Mail somebody a link to choose a new password.
   *
   * The admin never sees the link, and the account's current password keeps
   * working until it is used, so pressing this by mistake costs the user an
   * email and nothing else.
   *
   * @param id The user's id, not their address.
   * @throws HttpErrorResponse 409 when the account is suspended, and 500 when
   *   the mail could not be sent, which unlike the public form is reported
   *   rather than swallowed.
   */
  async sendPasswordReset(id: string): Promise<void> {
    await firstValueFrom(this.http.post(`/admin/users/${id}/password-reset`, {}));
  }

  /**
   * Create an account by inviting somebody to set their own password.
   *
   * The only way an account comes into being: self-service registration is
   * switched off, so there is no endpoint that takes an address and a
   * password and makes a user out of them.
   *
   * @returns The stored invitation. Deliberately no token: it exists only in
   *   the invitee's inbox, so that an admin never holds the credential that
   *   sets someone else's password.
   * @throws HttpErrorResponse 409 when the address already has an account.
   */
  async invite(invitation: CreateInvitationRequest): Promise<InvitationRecord> {
    return firstValueFrom(
      this.http.post<InvitationRecord>('/admin/invitations', invitation),
    );
  }
}
