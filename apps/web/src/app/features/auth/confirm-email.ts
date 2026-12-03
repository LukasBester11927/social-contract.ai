import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';

type ConfirmState = 'working' | 'done' | 'failed';

/** How long the success message is left up before moving on, in milliseconds. */
const HANDOVER_DELAY = 1200;

/**
 * Where the emailed link lands.
 *
 * It verifies on load rather than behind a button. The click that counts
 * already happened, in the mail client; asking for a second one here would be
 * a confirmation dialog for something the visitor has just confirmed.
 *
 * The token rides in the query string rather than the path so this route
 * cannot be confused with `/verify-email`, and so a malformed link fails here
 * with an explanation instead of falling through to the not-found page.
 */
@Component({
  selector: 'sc-confirm-email',
  imports: [MatIconModule, RouterLink],
  templateUrl: './confirm-email.html',
  styleUrl: './verify-email.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmEmail {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly state = signal<ConfirmState>('working');
  protected readonly errorMessage = signal('');

  /** Whether this browser is the one that registered. See `confirm`. */
  protected readonly signedIn = this.auth.isAuthenticated;

  constructor() {
    void this.confirm();
  }

  private async confirm(): Promise<void> {
    const token = this.route.snapshot.queryParamMap.get('token');

    if (!token) {
      this.errorMessage.set(
        'That link is missing its token. Try opening it from the email again.',
      );
      this.state.set('failed');
      return;
    }

    try {
      await this.auth.confirmEmail(token);
      this.state.set('done');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not confirm your email. The link may have expired.',
        ),
      );
      this.state.set('failed');
      return;
    }

    // Only forward a visitor who actually has a session here. Opening the link
    // in a mail client's browser is the common case and there is nothing
    // signed in there to send to a dashboard.
    if (this.auth.isAuthenticated()) {
      setTimeout(() => void this.router.navigateByUrl('/dashboard'), HANDOVER_DELAY);
    }
  }
}
