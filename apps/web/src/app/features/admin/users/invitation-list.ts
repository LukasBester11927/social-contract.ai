import { DatePipe, formatDate } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  LOCALE_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import {
  INVITATION_STATUS_LABELS,
  INVITATION_STATUSES,
  USER_ROLE_LABELS,
  USER_ROLES,
  type AdminInvitationRecord,
  type InvitationStatus,
  type UserRole,
} from '@social-contracts/shared/api-types';
import { AdminUsersService } from '../../../core/admin-users.service';
import { apiErrorMessage } from '../../../core/api-error';
import { settledValue } from '../../../core/resource-value';
import { Pager } from '../../publications/pager/pager';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import {
  adminInvitationFilterFrom,
  adminInvitationQueryParams,
  type AdminInvitationFilter,
} from './admin-invitation-query';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * User Management's Invitations tab: everybody who has been invited and has
 * not accepted, whether their link is still live, ran out, or was taken back.
 *
 * Only the newest invitation per address is listed, and none for an address
 * that already has an account; the API decides both. So each person appears
 * once, and the row's Resend is always the one that matters.
 *
 * Resend works on every row. On an expired one it is the renewal, on a revoked
 * one it is the undo, and on a pending one it is "they cannot find the
 * email". Revoke only works on a pending one, since an expired link already
 * works for nobody.
 */
@Component({
  selector: 'sc-invitation-list',
  imports: [DatePipe, MatIconModule, MatTooltipModule, Pager],
  templateUrl: './invitation-list.html',
  styleUrls: [
    '../../dashboard/dashboard-screen.scss',
    './user-management.scss',
    './invitation-list.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitationList {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly users = inject(AdminUsersService);
  private readonly confirmation = inject(ConfirmService);
  private readonly locale = inject(LOCALE_ID);

  protected readonly roles = USER_ROLES;
  protected readonly roleLabels = USER_ROLE_LABELS;
  protected readonly statuses = INVITATION_STATUSES;
  protected readonly statusLabels = INVITATION_STATUS_LABELS;

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => adminInvitationFilterFrom(this.params()));

  private readonly resource = this.users.invitations(this.filter);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /**
   * Whichever row is mid-request. Every row's buttons are disabled meanwhile,
   * not only this one's: one action at a time is the rule, and a button that
   * looks live but ignores the click reads as broken.
   */
  protected readonly pendingId = signal<string | null>(null);
  protected readonly actionError = signal('');

  /**
   * What a resend did. The row's dates move, but "a fresh link is on its way
   * and lasts until..." is the answer an admin pressed the button for.
   */
  protected readonly actionNotice = signal('');

  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'The invitations could not be loaded. Please try again.')
      : null;
  });

  protected readonly showsPager = computed(() => (this.meta()?.totalPages ?? 1) > 1);

  /** Whether any filter is set, which changes what the empty state says. */
  protected readonly isFiltered = computed(() => {
    const { search, role, status } = this.filter();
    return Boolean(search || role || status);
  });

  constructor() {
    // The Users tab's debounce, for the same reason: one navigation at the
    // end of typing rather than a history entry per letter.
    effect((onCleanup) => {
      const draft = this.searchDraft();

      if (draft === this.filter().search) {
        return;
      }

      const timer = setTimeout(
        () => this.navigate({ search: draft, page: 1 }),
        SEARCH_DEBOUNCE_MS,
      );

      onCleanup(() => clearTimeout(timer));
    });
  }

  /** Fetch the page again, after the screen has sent a new invitation. */
  reload(): void {
    this.resource.reload();
  }

  protected municipalityNames(invitation: AdminInvitationRecord): string {
    return invitation.municipalities.map((entry) => entry.name).join(', ');
  }

  protected selectRole(value: string): void {
    this.navigate({ role: (value || null) as UserRole | null, page: 1 });
  }

  protected selectStatus(value: string): void {
    this.navigate({ status: (value || null) as InvitationStatus | null, page: 1 });
  }

  protected goToPage(page: number): void {
    this.navigate({ page });
  }

  /**
   * Mail a fresh link, after asking.
   *
   * Asks because the email lands unprompted in somebody's inbox, and because
   * on a revoked row it hands back access an admin took away on purpose; the
   * wording changes to say so.
   */
  protected async resend(invitation: AdminInvitationRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    const revoked = invitation.status === 'revoked';
    const confirmed = await this.confirmation.ask({
      title: revoked ? 'Reinstate this invitation?' : 'Resend this invitation?',
      facts: this.facts(invitation),
      body: revoked
        ? 'This undoes the revocation. They are emailed a new link, and the expiry starts again from today.'
        : 'They are emailed a new link, and the expiry starts again from today. The link they were sent before stops working.',
      confirmLabel: 'Resend invitation',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(invitation.id);
    this.actionError.set('');
    this.actionNotice.set('');

    try {
      const sent = await this.users.resendInvitation(invitation.id);
      this.actionNotice.set(
        `A new invitation is on its way to ${sent.email}. The link works until ${formatDate(sent.expiresAt, 'd MMM y', this.locale)}.`,
      );
      this.resource.reload();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(
          error,
          `The invitation to ${invitation.email} could not be sent. Please try again.`,
        ),
      );
      // A failed send changes nothing, but a 409 means the row has moved on
      // under this page (accepted, or replaced by a newer invitation), and
      // the table should say so rather than offer the same button again.
      this.resource.reload();
    } finally {
      this.pendingId.set(null);
    }
  }

  /** Withdraw a pending invitation, after asking. */
  protected async revoke(invitation: AdminInvitationRecord): Promise<void> {
    if (invitation.status !== 'pending' || this.pendingId() !== null) {
      return;
    }

    const confirmed = await this.confirmation.ask({
      title: 'Revoke this invitation?',
      facts: this.facts(invitation),
      body: 'The link stops working straight away. They are not told. You can resend it later if this was a mistake.',
      confirmLabel: 'Revoke invitation',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(invitation.id);
    this.actionError.set('');
    this.actionNotice.set('');

    try {
      await this.users.revokeInvitation(invitation.id);
      this.resource.reload();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(
          error,
          `The invitation to ${invitation.email} could not be revoked. Please try again.`,
        ),
      );
      // Usually a 409: another admin revoked it, or it expired, since the
      // page loaded. Reloading turns the Revoke button off.
      this.resource.reload();
    } finally {
      this.pendingId.set(null);
    }
  }

  /** Who a row action is about, for the confirmation to name them. */
  private facts(invitation: AdminInvitationRecord) {
    return [
      { label: 'Email', value: invitation.email },
      { label: 'Role', value: this.roleLabels[invitation.role] },
      { label: 'Status', value: this.statusLabels[invitation.status] },
    ];
  }

  private navigate(changes: Partial<AdminInvitationFilter>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: adminInvitationQueryParams({ ...this.filter(), ...changes }),
    });
  }
}
