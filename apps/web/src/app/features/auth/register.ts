import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { AuthTabs } from './auth-tabs';
import { passwordStrength } from './password-strength';

/** Mirrors `password` in `apps/api/src/auth/auth.schemas.ts`. */
const MIN_PASSWORD_LENGTH = 12;

/** Mirrors `displayName` in the same file, which trims then caps at 120. */
const MAX_NAME_LENGTH = 120;

/**
 * The registration screen.
 *
 * Creates a `user` account and signs in with it, so there is no second
 * step: the API returns tokens from `POST /auth/register` exactly as login
 * does. Nothing here asks for a role; one sent in the body is ignored by the
 * server rather than rejected.
 */
@Component({
  selector: 'sc-register',
  imports: [AuthTabs, MatIconModule, MatTooltipModule, ReactiveFormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: './auth-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Register {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly passwordVisible = signal(false);

  /**
   * Mirrors the password control so the meter can be a computed signal.
   *
   * A reactive control is not a signal, and `toSignal(valueChanges)` would
   * bring an rxjs subscription along for one string. The template already
   * writes to this on every keystroke.
   */
  protected readonly password = signal('');
  protected readonly strength = computed(() => passwordStrength(this.password()));

  /**
   * Required here, though the API takes it as optional.
   *
   * An account with no name shows an email address everywhere a person should
   * be, and nothing later in the product asks for one: the onboarding form is
   * five dropdowns about the work someone does, not who they are. Collecting
   * it at the only moment somebody is already typing their details is cheaper
   * than a settings screen to go back and fill it in.
   */
  protected readonly form = this.formBuilder.nonNullable.group({
    displayName: [
      '',
      [
        Validators.required,
        // `required` alone passes a string of spaces, which would reach the
        // API, survive its trim and be stored as an empty name.
        Validators.pattern(/\S/),
        Validators.maxLength(MAX_NAME_LENGTH),
      ],
    ],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
    acceptedTerms: [false, Validators.requiredTrue],
  });

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly maxNameLength = MAX_NAME_LENGTH;

  protected showsError(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected togglePassword(): void {
    this.passwordVisible.update((visible) => !visible);
  }

  protected async onSubmit(): Promise<void> {
    if (this.submitting()) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { displayName, email, password } = this.form.getRawValue();

    this.submitting.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.register({ displayName: displayName.trim(), email, password });
      // Not the dashboard: the account exists but its address is unconfirmed,
      // and `verifiedGuard` would bounce them straight here anyway.
      await this.router.navigateByUrl('/verify-email');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not create your account. Please check your connection and try again.',
        ),
      );
      this.submitting.set(false);
    }
  }
}
