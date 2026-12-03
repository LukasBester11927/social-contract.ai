import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService, type SessionEndReason } from '../../core/auth.service';
import { safeReturnUrl } from './return-url';

/**
 * The sign-in screen.
 *
 * No Sign up half any more: self-service registration is switched off, and an
 * account now starts with an admin's invitation. `AuthTabs` is left in the
 * tree for the day it comes back.
 *
 * The form validates loosely on purpose. `Validators.email` catches a missing
 * `@` so nobody wastes a round trip on a typo, but nothing here checks the
 * password's shape: a rule that rejects a short password on the sign-in form
 * tells whoever is typing that the real one is longer, and the account this
 * form belongs to may predate whatever the rule currently says.
 */
@Component({
  selector: 'sc-login',
  imports: [MatIconModule, MatTooltipModule, ReactiveFormsModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: './auth-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Login {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly passwordVisible = signal(false);

  /**
   * Why the visitor is here, when the app signed them out rather than them
   * choosing to: `AuthService.endSession` sends `?reason=`. Read once, since
   * signing in leaves the screen anyway. Anything else in the parameter is
   * ignored rather than shown.
   */
  protected readonly signedOutReason: SessionEndReason | null = (() => {
    const reason = this.route.snapshot.queryParamMap.get('reason');
    return reason === 'suspended' || reason === 'expired' ? reason : null;
  })();

  protected readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
    rememberMe: [true],
  });

  protected showsError(name: 'email' | 'password'): boolean {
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
      // Every control is still untouched after a submit from an empty form, so
      // without this nothing on the screen changes.
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.login(this.form.getRawValue());
      await this.router.navigateByUrl(
        safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')),
      );
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not sign you in. Please check your connection and try again.',
        ),
      );
      this.submitting.set(false);
    }
  }
}
