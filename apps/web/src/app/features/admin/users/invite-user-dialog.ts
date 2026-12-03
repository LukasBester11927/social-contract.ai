import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import {
  USER_ROLE_LABELS,
  USER_ROLES,
  type UserRole,
} from '@social-contracts/shared/api-types';
import { AdminUsersService } from '../../../core/admin-users.service';
import { apiErrorMessage } from '../../../core/api-error';
import { MunicipalityAccessPicker } from './municipality-access-picker';

/**
 * Create an account by inviting somebody to it.
 *
 * This is the only way one comes into being. Self-service registration is
 * switched off, so there is no endpoint that takes an address and a password
 * and makes a user: `POST /admin/invitations` writes the invitation and mails
 * a link, and the invitee sets their own password from it.
 *
 * Which also means the account does not exist when this dialog closes, so
 * there is no new row under Users. The confirmation says so, and the screen
 * moves to the Invitations tab, where the invitation is.
 *
 * The municipalities are chosen here rather than left for a second visit to
 * the edit dialog, because the invitation carries them: the invitee is
 * assigned them the moment they accept, so somebody who opens the link at
 * midnight lands on a dashboard with something in it. Choosing none is
 * allowed and means an empty picker until an admin decides.
 */
@Component({
  selector: 'sc-invite-user-dialog',
  imports: [MatIconModule, MunicipalityAccessPicker, ReactiveFormsModule],
  templateUrl: './invite-user-dialog.html',
  styleUrl: '../admin-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InviteUserDialog {
  private readonly formBuilder = inject(FormBuilder);
  private readonly users = inject(AdminUsersService);
  private readonly dialogRef = inject(MatDialogRef<InviteUserDialog, boolean>);

  protected readonly roles = USER_ROLES;
  protected readonly roleLabels = USER_ROLE_LABELS;
  protected readonly isSending = signal(false);
  protected readonly errorMessage = signal('');

  /** The address the invitation went to, once it has. Null until then. */
  protected readonly sentTo = signal<string | null>(null);

  /**
   * How many municipalities the sent invitation carries, read back off the
   * response rather than off the picker: the API is what decides, and a code
   * it refused would never have got this far.
   */
  protected readonly sentCount = signal(0);

  protected readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    role: ['user' as UserRole, Validators.required],
  });

  /**
   * The picker's chosen codes. A signal beside the form rather than a control
   * in it, for the reason the edit dialog gives: the value is an array, and a
   * `FormArray` of checkboxes would be rebuilt every time the picker's search
   * changed.
   */
  protected readonly municipalityCodes = signal<string[]>([]);

  /** Drives the picker's "admins see everything anyway" note. */
  private readonly selectedRole = toSignal(this.form.controls.role.valueChanges, {
    initialValue: this.form.controls.role.value,
  });

  protected readonly reachesEverything = computed(
    () => this.selectedRole() === 'admin',
  );

  protected showsError(control: 'email' | 'role'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.dirty || field.touched);
  }

  protected async send(): Promise<void> {
    if (this.form.invalid || this.isSending()) {
      this.form.markAllAsTouched();
      return;
    }

    const { email, role } = this.form.getRawValue();

    this.isSending.set(true);
    this.errorMessage.set('');

    try {
      const invitation = await this.users.invite({
        email: email.trim(),
        role,
        municipalityCodes: this.municipalityCodes(),
      });
      this.sentTo.set(invitation.email);
      this.sentCount.set(invitation.municipalities.length);
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(error, 'The invitation could not be sent. Please try again.'),
      );
    } finally {
      this.isSending.set(false);
    }
  }

  /**
   * @returns True when an invitation was sent, so the directory knows to show
   *   it on the Invitations tab.
   */
  protected close(): void {
    this.dialogRef.close(this.sentTo() !== null);
  }
}
