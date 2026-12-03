import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { CaptchaField } from '../captcha/captcha-field';

/**
 * Where the login form's "Forgot password" link goes: an address in, a reset
 * link in that inbox if it has an account.
 *
 * The confirmation says "if" and has to. The API answers 202 to every
 * address so that this form cannot be used to find out who has signed up,
 * and a page that said "we've sent it" would be telling somebody who typed a
 * stranger's address that the stranger has an account, or lying to somebody
 * who mistyped their own.
 *
 * It carries the reCAPTCHA checkbox, as the contact form does: anybody can
 * reach it, and every submission can put a message in somebody's inbox.
 */
@Component({
  selector: 'sc-forgot-password',
  imports: [CaptchaField, ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.html',
  styleUrl: './auth-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPassword {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal('');

  /** The address the link went to, once it has. Null while the form is up. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    // Validated by `CaptchaField` itself, which knows whether there is a
    // widget to tick at all.
    captchaToken: [''],
  });

  protected showsError(name: 'email' | 'captchaToken'): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected async onSubmit(): Promise<void> {
    if (this.submitting()) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { captchaToken } = this.form.getRawValue();
    const email = this.form.getRawValue().email.trim();

    this.submitting.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.forgotPassword({ email, captchaToken });
      this.sentTo.set(email);
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not send the request. Please check your connection and try again.',
        ),
      );
    } finally {
      this.submitting.set(false);
      // Spent by the API's check whether or not the request went through, so
      // the next attempt, or "Use a different address", needs a fresh tick.
      this.form.controls.captchaToken.reset();
    }
  }

  /** Back to the form, for somebody who mistyped the address. */
  protected tryAgain(): void {
    this.sentTo.set(null);
  }
}
