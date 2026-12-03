import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import {
  USER_ROLE_LABELS,
  USER_ROLES,
  type AdminUserRecord,
  type UserRole,
} from '@social-contracts/shared/api-types';
import { AdminUsersService } from '../../../core/admin-users.service';
import { apiErrorMessage } from '../../../core/api-error';
import { AuthService } from '../../../core/auth.service';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import { MunicipalityAccessPicker } from './municipality-access-picker';

/**
 * Edit one account: the role, the municipalities it may open, and whether it
 * may still sign in.
 *
 * Those three are the whole of `PATCH /admin/users/:id`, and the endpoint is
 * deliberately that short: an address is a login identifier and a display
 * name is the person's own, so neither is an administrator's to rewrite. The
 * form therefore shows them as fixed text rather than as disabled inputs,
 * which would suggest they are editable somewhere else.
 *
 * Suspending is also what "delete" means here. There is no DELETE on the
 * endpoint, because a deleted row would take the audit trail that references
 * it away with it.
 *
 * The municipalities are a signal beside the form rather than a control in
 * it, because their value is an array of codes: a `FormArray` of checkboxes
 * would have to be rebuilt whenever the picker's own search changed, which
 * would drop every tick that had scrolled out of view.
 */
@Component({
  selector: 'sc-edit-user-dialog',
  imports: [MatIconModule, MunicipalityAccessPicker, ReactiveFormsModule],
  templateUrl: './edit-user-dialog.html',
  styleUrl: '../admin-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditUserDialog {
  private readonly formBuilder = inject(FormBuilder);
  private readonly users = inject(AdminUsersService);
  private readonly auth = inject(AuthService);
  private readonly confirmation = inject(ConfirmService);
  private readonly dialogRef = inject(MatDialogRef<EditUserDialog, boolean>);

  protected readonly user = inject<AdminUserRecord>(MAT_DIALOG_DATA);
  protected readonly roles = USER_ROLES;
  protected readonly roleLabels = USER_ROLE_LABELS;

  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal('');

  /**
   * Whether this row is the admin's own account.
   *
   * The API refuses a role change or a suspension aimed at oneself, so those
   * two controls are disabled here, which says so before the request rather
   * than after a 403. The municipalities stay editable and so does Save: the
   * API accepts that change from anybody, and with the other two controls
   * locked it is the only thing a save of one's own account can send.
   *
   * Declared above the form because the form reads it.
   */
  protected readonly isSelf = computed(() => this.auth.user()?.id === this.user.id);

  /**
   * Disabled through the form, not with `[attr.disabled]` in the template.
   * The form directive sets the element's `disabled` property when it binds
   * the control, which wipes the attribute out, so the role and the
   * suspension on one's own account were drawn live. `getRawValue()` still
   * reads a disabled control, so `save()` sees the unchanged value and sends
   * nothing for it.
   */
  protected readonly form = this.formBuilder.nonNullable.group({
    role: [
      { value: this.user.role as UserRole, disabled: this.isSelf() },
      Validators.required,
    ],
    disabled: [{ value: this.user.disabledAt !== null, disabled: this.isSelf() }],
  });

  /**
   * The codes the picker holds, seeded from what the account already has.
   *
   * The record carries the stored assignments whatever the role, so an admin
   * being edited shows the ticks that would apply if they were made an
   * ordinary user again, rather than an empty list that a save would write.
   */
  protected readonly municipalityCodes = signal(
    this.user.municipalities.map((entry) => entry.code),
  );

  /**
   * The role as the form currently has it, not as the account was loaded
   * with, so the picker's "admins see everything" note appears the moment the
   * dropdown is changed rather than after a save and a reopen.
   */
  private readonly selectedRole = toSignal(this.form.controls.role.valueChanges, {
    initialValue: this.form.controls.role.value,
  });

  protected readonly reachesEverything = computed(
    () => this.selectedRole() === 'admin',
  );

  protected async save(): Promise<void> {
    if (this.form.invalid || this.isSaving()) {
      return;
    }

    const { role, disabled } = this.form.getRawValue();

    // An empty body is a 422: the endpoint refuses a PATCH that would do
    // nothing rather than answering 200 to a client with a typo in a field
    // name. Nothing changed here means there is nothing to send.
    //
    // The municipalities are compared as sets rather than by identity: the
    // picker rebuilds its array on every tick, so the reference always
    // differs even when the answer does not.
    const changes = {
      ...(role === this.user.role ? {} : { role }),
      ...(disabled === (this.user.disabledAt !== null) ? {} : { disabled }),
      ...(this.municipalitiesUnchanged()
        ? {}
        : { municipalityCodes: this.municipalityCodes() }),
    };

    if (Object.keys(changes).length === 0) {
      this.dialogRef.close(false);
      return;
    }

    if (!(await this.confirmSignOut(changes))) {
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set('');

    try {
      await this.users.update(this.user.id, changes);
      this.dialogRef.close(true);
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(error, 'That change could not be saved. Please try again.'),
      );
      this.isSaving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }

  /**
   * Ask before a save that signs the account out everywhere.
   *
   * A role change and a suspension both revoke every session the account
   * holds, so they are confirmed the way the row's own Suspend button is.
   * Changing the municipalities revokes nothing and is not asked about, and
   * neither is a restore made here: unticking the box is already deliberate.
   *
   * @returns True when nothing needs confirming, or the admin confirmed.
   */
  private async confirmSignOut(changes: {
    role?: UserRole;
    disabled?: boolean;
  }): Promise<boolean> {
    const suspending = changes.disabled === true;

    if (!suspending && changes.role === undefined) {
      return true;
    }

    const consequences = [
      changes.role === undefined
        ? null
        : `Their role changes from ${this.roleLabels[this.user.role]} to ${this.roleLabels[changes.role]}.`,
      suspending
        ? 'The account is suspended and cannot sign in until it is restored.'
        : null,
      'They are signed out everywhere at once.',
    ];

    return this.confirmation.ask({
      title: suspending ? 'Suspend this account?' : "Change this account's role?",
      facts: [
        { label: 'Email', value: this.user.email },
        { label: 'Name', value: this.user.displayName || 'Not given' },
      ],
      body: consequences.filter(Boolean).join(' '),
      confirmLabel: suspending ? 'Save and suspend' : 'Change role',
      tone: suspending ? 'danger' : 'primary',
    });
  }

  /**
   * Whether the ticks still say what the account already says.
   *
   * By membership rather than by order, because the picker writes its array
   * out of a `Set` and the order it lands in is not the order the API sent.
   */
  private municipalitiesUnchanged(): boolean {
    const chosen = this.municipalityCodes();
    const existing = this.user.municipalities;

    return (
      chosen.length === existing.length &&
      existing.every((entry) => chosen.includes(entry.code))
    );
  }
}
