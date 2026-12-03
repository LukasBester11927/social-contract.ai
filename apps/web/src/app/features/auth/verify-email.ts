import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';

/** What the Resend button is doing. */
type ResendState = 'idle' | 'sending' | 'sent' | 'failed';

/**
 * The holding screen between registering and confirming an address.
 *
 * Reached from registration, and from anywhere the `verifiedGuard` turns
 * someone away. There is no "I have verified, let me in" button: the only way
 * out is the emailed link, and a button that re-checks would mostly teach
 * people to press it instead of opening their inbox.
 */
@Component({
  selector: 'sc-verify-email',
  imports: [MatIconModule],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerifyEmail {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly state = signal<ResendState>('idle');
  protected readonly errorMessage = signal('');

  /** The address the link went to, shown so a typo is obvious. */
  protected readonly email = this.auth.user;

  protected async resend(): Promise<void> {
    if (this.state() === 'sending') {
      return;
    }

    this.state.set('sending');
    this.errorMessage.set('');

    try {
      await this.auth.resendVerification();
      this.state.set('sent');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not send another email just now. Please try again shortly.',
        ),
      );
      this.state.set('failed');
    }
  }

  /**
   * Leave the flow without leaving the account.
   *
   * Home rather than a sign-out: the session is real and the marketing site is
   * still worth browsing. `/dashboard` will send them back here.
   */
  protected async close(): Promise<void> {
    await this.router.navigateByUrl('/');
  }
}
