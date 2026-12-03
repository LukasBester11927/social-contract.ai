import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  USER_ROLE_LABELS,
  USER_ROLES,
  type AdminUserRecord,
  type UserRole,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import { AdminUsersService } from '../../../core/admin-users.service';
import { apiErrorMessage } from '../../../core/api-error';
import { AuthService } from '../../../core/auth.service';
import { Pager } from '../../publications/pager/pager';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import {
  adminUserFilterFrom,
  adminUserQueryParams,
  type AdminUserStatusFilter,
} from './admin-user-query';
import { EditUserDialog } from './edit-user-dialog';
import { InvitationList } from './invitation-list';
import { InviteUserDialog } from './invite-user-dialog';
import { settledValue } from '../../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/** The directory's two tabs, named in the URL as `view`. */
export type UserManagementView = 'users' | 'invitations';

/**
 * The account directory, in two tabs: Users (search, filters, table, pager)
 * and Invitations, which is `InvitationList`.
 *
 * Tabs rather than two tables stacked on one page, because each has its own
 * filters and pager, and two of each on one screen would need prefixed query
 * parameters to keep them apart. `?view=invitations` picks the second tab and
 * its absence the first, so every link into the directory from before the
 * tabs existed still lands where it did.
 *
 * The filter lives in the URL rather than in a field on this class, the way
 * the publications library's does, so that a support conversation can be
 * handed a link to the search somebody is asking about, and so the back
 * button walks back through those searches.
 *
 * Three things this screen cannot do, because the API deliberately cannot
 * either. It cannot delete an account: `users.disabled_at` is what "removed"
 * means, so that stopping somebody does not take the audit trail referencing
 * them away, and Suspend is the control that does it. It cannot create one
 * directly: registration is invitation only, so Invite user sends an
 * invitation, which waits on the Invitations tab until the invitee opens the
 * link and becomes a row here. And it cannot edit an
 * address or a display name, which are the person's own.
 */
@Component({
  selector: 'sc-user-management',
  imports: [
    DatePipe,
    InvitationList,
    MatIconModule,
    MatTooltipModule,
    NgTemplateOutlet,
    Pager,
    RouterLink,
  ],
  templateUrl: './user-management.html',
  styleUrls: ['../../dashboard/dashboard-screen.scss', './user-management.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManagement {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly users = inject(AdminUsersService);
  private readonly dialog = inject(MatDialog);
  private readonly confirmation = inject(ConfirmService);
  private readonly auth = inject(AuthService);

  protected readonly roles = USER_ROLES;
  protected readonly roleLabels = USER_ROLE_LABELS;

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly view = computed<UserManagementView>(() =>
    this.params().get('view') === 'invitations' ? 'invitations' : 'users',
  );

  protected readonly filter = computed(() => adminUserFilterFrom(this.params()));

  /** Null on the Invitations tab, so the user list is not fetched behind it. */
  private readonly resource = this.users.list(
    computed(() => (this.view() === 'users' ? this.filter() : null)),
  );

  private readonly invitationList = viewChild(InvitationList);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /**
   * Whichever row is mid-request, or null when nothing is in flight. Every
   * row's actions are disabled meanwhile: the handlers refuse a second action
   * anyway, and a button that looks live but ignores the click reads as
   * broken.
   */
  protected readonly pendingId = signal<string | null>(null);

  /**
   * A failed suspend, restore or reset. The list's own failures are
   * `errorMessage`.
   */
  protected readonly actionError = signal('');

  /**
   * What a row action did, when there is nothing in the table to show it.
   * Suspending changes the status pill; sending a reset changes nothing a
   * reload would draw, so without this the button looks as if it did nothing.
   */
  protected readonly actionNotice = signal('');

  /**
   * What is in the search box, which runs ahead of what is in the URL.
   *
   * A `linkedSignal` rather than a plain one so that arriving on
   * `?search=nomsa`, or going back to it, fills the box: it re-reads its
   * source whenever the route changes but still takes local writes between
   * times.
   */
  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(
          error,
          'The user directory could not be loaded. Please try again.',
        )
      : null;
  });

  /**
   * Whether the pager is worth drawing.
   *
   * A filter that matches nothing still reports one page, and a pager showing
   * a lone disabled "1" under an empty table is noise.
   */
  protected readonly showsPager = computed(() => (this.meta()?.totalPages ?? 1) > 1);

  constructor() {
    // Navigating on every keystroke would put a history entry behind each
    // letter and fire a request for each one too. The timer is cleared on the
    // next keystroke, so only the pause at the end of typing navigates.
    effect((onCleanup) => {
      const draft = this.searchDraft();

      // The Invitations tab has its own box under the same parameter name.
      if (this.view() !== 'users' || draft === this.filter().search) {
        return;
      }

      const timer = setTimeout(
        () => this.navigate({ search: draft, page: 1 }),
        SEARCH_DEBOUNCE_MS,
      );

      onCleanup(() => clearTimeout(timer));
    });
  }

  /**
   * True for the signed-in admin's own row, whose role and suspension the API
   * refuses to change.
   */
  protected isSelf(user: AdminUserRecord): boolean {
    return this.auth.user()?.id === user.id;
  }

  /**
   * The assigned municipalities as one line, for the count cell's tooltip.
   *
   * A tooltip rather than a column of chips: a table of 25 rows each carrying
   * a dozen municipality names is unreadable, and the number is what the
   * column is scanned for. The names are what the edit dialog is opened to
   * see.
   */
  protected municipalityNames(user: AdminUserRecord): string {
    return user.municipalities.map((entry) => entry.name).join(', ');
  }

  protected selectRole(value: string): void {
    this.navigate({ role: (value || null) as UserRole | null, page: 1 });
  }

  protected selectStatus(value: string): void {
    this.navigate({ status: (value || null) as AdminUserStatusFilter, page: 1 });
  }

  protected goToPage(page: number): void {
    this.navigate({ page });
  }

  protected async edit(user: AdminUserRecord): Promise<void> {
    const ref = this.dialog.open<EditUserDialog, AdminUserRecord, boolean>(
      EditUserDialog,
      {
        ...DIALOG_OPTIONS,
        data: user,
        ariaLabelledBy: 'edit-user-title',
      },
    );

    if (await firstValueFrom(ref.afterClosed())) {
      this.resource.reload();
    }
  }

  protected async invite(): Promise<void> {
    const ref = this.dialog.open<InviteUserDialog, undefined, boolean>(
      InviteUserDialog,
      {
        ...DIALOG_OPTIONS,
        ariaLabelledBy: 'invite-user-title',
      },
    );

    if (!(await firstValueFrom(ref.afterClosed()))) {
      return;
    }

    // The new invitation is on the Invitations tab, not here, so that is
    // where to look at it. Navigating to the tab already showing does
    // nothing, hence the reload.
    if (this.view() === 'invitations') {
      this.invitationList()?.reload();
    } else {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { view: 'invitations' },
      });
    }
  }

  /**
   * Suspend or restore from the row, after asking.
   *
   * The same `disabled` flag the edit dialog writes, without the form: it is
   * what stands in for a delete here. It still asks, because a suspension
   * revokes every session the account holds, so a slip of the mouse signs
   * somebody out mid-task. Restoring asks too, since it hands back access an
   * admin took away on purpose.
   */
  protected async toggleDisabled(user: AdminUserRecord): Promise<void> {
    if (this.isSelf(user) || this.pendingId() !== null) {
      return;
    }

    const suspending = user.disabledAt === null;
    const confirmed = await this.confirmation.ask(
      suspending
        ? {
            title: 'Suspend this account?',
            facts: userFacts(user),
            body: 'They are signed out everywhere at once and cannot sign in again until the account is restored. Nothing recorded against them is removed.',
            confirmLabel: 'Suspend account',
            tone: 'danger',
          }
        : {
            title: 'Restore this account?',
            facts: userFacts(user),
            body: 'They can sign in again straight away, with the role and municipalities they had before.',
            confirmLabel: 'Restore account',
          },
    );

    if (!confirmed) {
      return;
    }

    this.pendingId.set(user.id);
    this.actionError.set('');
    this.actionNotice.set('');

    try {
      await this.users.update(user.id, { disabled: suspending });
      this.resource.reload();
    } catch (error) {
      const verb = suspending ? 'suspended' : 'restored';
      this.actionError.set(
        apiErrorMessage(error, `${user.email} could not be ${verb}. Please try again.`),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  /**
   * Mail the account holder a link to choose a new password, after asking.
   *
   * Nothing changes until the holder uses the link, and their current
   * password keeps working until then. It asks anyway: the email lands in
   * somebody's inbox unprompted, and one sent to the wrong row is a message
   * that cannot be taken back. The admin never sees the link, which is the
   * point: an admin who could set somebody's password could sign in as them.
   */
  protected async sendPasswordReset(user: AdminUserRecord): Promise<void> {
    if (user.disabledAt !== null || this.pendingId() !== null) {
      return;
    }

    const confirmed = await this.confirmation.ask({
      title: 'Send a password reset email?',
      facts: userFacts(user),
      body: 'They are mailed a link to choose a new password, valid for one hour. Their current password keeps working until they use it.',
      confirmLabel: 'Send email',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(user.id);
    this.actionError.set('');
    this.actionNotice.set('');

    try {
      await this.users.sendPasswordReset(user.id);
      this.actionNotice.set(`A password reset email is on its way to ${user.email}.`);
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(
          error,
          `The password reset email to ${user.email} could not be sent. Please try again.`,
        ),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  private navigate(
    changes: Partial<{
      search: string;
      role: UserRole | null;
      status: AdminUserStatusFilter;
      page: number;
    }>,
  ): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: adminUserQueryParams({ ...this.filter(), ...changes }),
    });
  }
}

/** Who a row action is about, for the confirmation to name them. */
function userFacts(user: AdminUserRecord) {
  return [
    { label: 'Email', value: user.email },
    { label: 'Name', value: user.displayName || 'No name given' },
  ];
}

/**
 * Both dialogs are the same small form, so they open the same way.
 *
 * `sc-dialog` is what gives the Material panel its padding and surface:
 * `.mat-mdc-dialog-surface` sits in an overlay at the end of the body, which
 * no component stylesheet can reach. Each caller adds its own
 * `ariaLabelledBy`, so a screen reader announces which dialog opened rather
 * than "dialog".
 */
const DIALOG_OPTIONS = {
  panelClass: 'sc-dialog',
  width: 'min(32rem, calc(100vw - 2rem))',
  maxHeight: 'calc(100vh - 2rem)',
  autoFocus: 'first-tabbable',
  restoreFocus: true,
} as const;
