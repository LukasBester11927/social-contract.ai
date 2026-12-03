import { HttpErrorResponse } from '@angular/common/http';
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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { passwordStrength } from './password-strength';

/** Mirrors `password` in `apps/api/src/auth/auth.schemas.ts`. */
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

/**
 * Mirrors `resetPasswordSchema`. A link a mail client wrapped or truncated
 * fails this, and is better told so on arrival than after typing a password.
 */
const TOKEN_SHAPE = /^[a-f0-9]{64}$/;

type ResetState = 'ready' | 'done' | 'dead';

/**
 * Where a reset link lands: `/reset-password?token=...`, the URL
 * `password-reset.service` builds against `WEB_APP_URL`, whether the visitor
 * asked for it or an admin sent it.
 *
 * The token is in the query string, as the verification link's is, so a link
 * that lost its token in transit fails here with an explanation rather than
 * falling through to the not-found page.
 *
 * There is no preview call before the form, unlike an invitation. The API
 * has nothing to show about a reset link beyond whether it works, and asking
 * would only move the "that link has expired" message one screen earlier; it
 * is checked when the password is submitted instead.
 *
 * Success does not sign the visitor in. The API has just revoked every
 * session the account had, and the next useful thing is to prove the new
 * password works, so the page hands them to the login form.
 */
@Component({
  selector: 'sc-reset-password',
  imports: [MatIconModule, MatTooltipModule, ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.html',
  styleUrl: './auth-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPassword {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  /** Read once from the snapshot, for the reason `AcceptInvitation` gives. */
  private readonly token = (
    this.route.snapshot.queryParamMap.get('token') ?? ''
  ).trim();

  private readonly wellFormed = TOKEN_SHAPE.test(this.token);

  protected readonly state = signal<ResetState>(this.wellFormed ? 'ready' : 'dead');
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal(
    this.wellFormed
      ? ''
      : 'That link is incomplete. Try opening it from the email again, or ask for a new one.',
  );
  protected readonly passwordVisible = signal(false);

  /** Mirrors the password control so the meter can be a computed signal. */
  protected readonly password = signal('');
  protected readonly strength = computed(() => passwordStrength(this.password()));

  protected readonly form = this.formBuilder.nonNullable.group({
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(MIN_PASSWORD_LENGTH),
        Validators.maxLength(MAX_PASSWORD_LENGTH),
      ],
    ],
  });

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly maxLength = MAX_PASSWORD_LENGTH;

  protected showsError(): boolean {
    const control = this.form.controls.password;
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

    this.submitting.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.resetPassword(this.token, this.form.getRawValue().password);
      this.state.set('done');
    } catch (error) {
      // A 400 means the link itself is spent or expired, and no password typed
      // into this form will change that, so the form goes and the way to a new
      // link takes its place. Anything else may well work on a second press.
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not reset your password. Please check your connection and try again.',
        ),
      );

      if (error instanceof HttpErrorResponse && error.status === 400) {
        this.state.set('dead');
      }
    } finally {
      this.submitting.set(false);
    }
  }
}
