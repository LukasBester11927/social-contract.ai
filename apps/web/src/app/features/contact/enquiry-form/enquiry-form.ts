import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
  type FormControl,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api-error';
import { AuthService } from '../../../core/auth.service';
import { ContactService } from '../../../core/contact.service';
import { CaptchaField } from '../../captcha/captcha-field';

/** Where a submission has got to. Drives the button and what sits below it. */
type SubmitState = 'idle' | 'sending' | 'sent' | 'failed';

/**
 * The contact form.
 *
 * Field limits mirror `contactEnquirySchema` on the API so a submission is
 * rejected here, next to the offending field, rather than as one banner after
 * a round trip. The server still validates: this is a courtesy, not a control.
 *
 * It serves both shells: the public `/contact` page and `/dashboard/contact`
 * inside the private area. A signed-in author finds their name and address
 * already filled in from the session, and both stay editable, because the
 * reply goes to whatever address is in the box and somebody may well want it
 * sent to a shared inbox rather than to their login.
 */
@Component({
  selector: 'sc-enquiry-form',
  imports: [CaptchaField, ReactiveFormsModule, RouterLink],
  templateUrl: './enquiry-form.html',
  styleUrl: './enquiry-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EnquiryForm {
  private readonly formBuilder = inject(FormBuilder);
  private readonly contact = inject(ContactService);
  private readonly auth = inject(AuthService);

  /**
   * Stored on the row as `source_page`, so the team can tell an enquiry from
   * a client inside the portal from one off the marketing site.
   */
  readonly sourcePage = input('/contact');

  protected readonly state = signal<SubmitState>('idle');
  protected readonly errorMessage = signal('');
  protected readonly reference = signal('');

  private readonly author = this.prefill();

  /**
   * First and last name are separate boxes but one `full_name` column.
   *
   * The API takes a single `fullName`, which is the right shape for a
   * free-text enquiry: a contact form is not a place to argue with people
   * about which part of their name is the surname. The two boxes are joined
   * on submit. Going the other way, a display name is split at its first
   * space, which is wrong for some names and harmless for all of them: the
   * two halves are joined straight back together.
   */
  protected readonly form = this.formBuilder.nonNullable.group({
    firstName: [this.author.firstName, [Validators.required, Validators.maxLength(74)]],
    lastName: [this.author.lastName, [Validators.required, Validators.maxLength(74)]],
    email: [
      this.author.email,
      [Validators.required, Validators.email, Validators.maxLength(254)],
    ],
    phone: ['', [Validators.required, Validators.maxLength(30)]],
    subject: ['', [Validators.required, Validators.maxLength(200)]],
    message: [
      '',
      [Validators.required, Validators.minLength(10), Validators.maxLength(5000)],
    ],
    consent: [false, Validators.requiredTrue],
    // Validated by `CaptchaField` itself, which knows whether there is a
    // widget to tick at all.
    captchaToken: [''],
  });

  /**
   * What the session already knows about the author.
   *
   * @returns Empty strings for an anonymous visitor, or for an account with
   *   no display name, so the public form starts blank exactly as before.
   */
  private prefill(): { firstName: string; lastName: string; email: string } {
    const user = this.auth.user();
    const [firstName = '', ...rest] = (user?.displayName ?? '').trim().split(/\s+/);
    return { firstName, lastName: rest.join(' '), email: user?.email ?? '' };
  }

  /** True once the control has been touched and is invalid, which is when a message earns its place. */
  protected showsError(name: keyof typeof this.form.controls): boolean {
    const control: FormControl = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected async onSubmit(): Promise<void> {
    if (this.state() === 'sending') {
      return;
    }

    if (this.form.invalid) {
      // Without this, a visitor who submits an empty form sees nothing change:
      // every control is still untouched, so no message has been shown yet.
      this.form.markAllAsTouched();
      return;
    }

    const { firstName, lastName, email, phone, subject, message, captchaToken } =
      this.form.getRawValue();

    this.state.set('sending');
    this.errorMessage.set('');

    try {
      const created = await this.contact.submitEnquiry({
        fullName: `${firstName.trim()} ${lastName.trim()}`.trim(),
        email,
        phone,
        subject,
        message,
        sourcePage: this.sourcePage(),
        consentGiven: true,
        captchaToken,
      });
      this.reference.set(created.id);
      this.state.set('sent');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not send your message. Please check your connection and try again.',
        ),
      );
      this.state.set('failed');
      // Spent by the API's check even though the enquiry was refused, so the
      // next attempt needs a fresh tick.
      this.form.controls.captchaToken.reset();
    }
  }
}
