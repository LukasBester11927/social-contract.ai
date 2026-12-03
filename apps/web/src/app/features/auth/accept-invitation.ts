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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { InvitationPreview } from '@social-contracts/shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { passwordStrength } from './password-strength';

/** Mirrors `password` in `apps/api/src/auth/auth.schemas.ts`. */
const MIN_PASSWORD_LENGTH = 12;

/** Mirrors `displayName` in the same file, which trims then caps at 120. */
const MAX_NAME_LENGTH = 120;

type InviteState = 'loading' | 'ready' | 'dead';

/**
 * Where an invitation link lands: `/invitations/:token`, the path
 * `createInvitation` builds against `WEB_APP_URL`.
 *
 * The preview is fetched before anything is asked for, so the page can say
 * which address is being claimed and who sent the invitation. Somebody who
 * was not expecting this should be able to tell what it is without typing a
 * password first.
 *
 * No route guard. The link is opened from a mail client, which is routinely a
 * browser with no session in it, and the invitation is the credential here.
 */
@Component({
  selector: 'sc-accept-invitation',
  imports: [MatIconModule, MatTooltipModule, ReactiveFormsModule, RouterLink],
  templateUrl: './accept-invitation.html',
  styleUrl: './auth-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AcceptInvitation {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /**
   * The token out of the path, read once.
   *
   * From the snapshot rather than a bound signal input, as `ConfirmEmail`
   * does: a signal input is not populated until after construction, and this
   * component has nothing to do before it has the token. The snapshot is
   * enough because the route is never reused with a second token while it is
   * mounted; every link arrives as a fresh navigation out of a mail client.
   */
  private readonly token = this.route.snapshot.paramMap.get('token') ?? '';

  protected readonly state = signal<InviteState>('loading');
  protected readonly invitation = signal<InvitationPreview | null>(null);
  protected readonly submitting = signal(false);
  /**
   * The municipalities on the invitation as one line.
   *
   * Names alone, without the codes the picker shows an admin: an invitee has
   * no use for a demarcation code, and this is the first thing they ever see
   * of the product.
   */
  protected readonly municipalityNames = computed(() =>
    (this.invitation()?.municipalities ?? []).map((entry) => entry.name).join(', '),
  );

  protected readonly errorMessage = signal('');
  protected readonly passwordVisible = signal(false);

  /** Mirrors the password control so the meter can be a computed signal. */
  protected readonly password = signal('');
  protected readonly strength = computed(() => passwordStrength(this.password()));

  /**
   * `displayName` is optional here, unlike on the registration form.
   *
   * The account already exists as far as the admin who created it is
   * concerned, and the invitee is finishing somebody else's form. Blocking
   * them on a field the API treats as optional would be a worse trade than an
   * account that shows an address until its owner fills the name in.
   */
  protected readonly form = this.formBuilder.nonNullable.group({
    displayName: ['', Validators.maxLength(MAX_NAME_LENGTH)],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
    acceptedTerms: [false, Validators.requiredTrue],
  });

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly maxNameLength = MAX_NAME_LENGTH;

  constructor() {
    void this.load();
  }

  protected showsError(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected togglePassword(): void {
    this.passwordVisible.update((visible) => !visible);
  }

  /**
   * Fetch the preview.
   *
   * Every failure lands in the same dead state, with the API's own message.
   * It distinguishes the three cases that matter to the reader already: a
   * link that never worked, one that has expired, and one that has been used,
   * which is the only one where "sign in" is the useful next step.
   */
  private async load(): Promise<void> {
    try {
      this.invitation.set(await this.auth.previewInvitation(this.token));
      this.state.set('ready');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'That invitation link is invalid or has expired. Ask whoever invited you to send another.',
        ),
      );
      this.state.set('dead');
    }
  }

  protected async onSubmit(): Promise<void> {
    if (this.submitting()) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { displayName, password } = this.form.getRawValue();
    const name = displayName.trim();

    this.submitting.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.acceptInvitation(this.token, {
        password,
        // Omitted rather than sent empty, so the column stays null and
        // "no name yet" keeps meaning one thing.
        ...(name ? { displayName: name } : {}),
      });

      // To the dashboard, and the guards decide from there. An ordinary
      // invitee has no profile yet and `onboardedGuard` sends them on to the
      // form; an admin is exempt from it and stays. Navigating to
      // `/onboarding` directly used to put an invited admin in front of a
      // survey the guards would never have asked them for.
      await this.router.navigateByUrl('/dashboard');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not set up your account. Please check your connection and try again.',
        ),
      );
      this.submitting.set(false);
    }
  }
}
