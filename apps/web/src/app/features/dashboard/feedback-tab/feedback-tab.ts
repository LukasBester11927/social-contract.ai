import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  CITIZEN_FEEDBACK_QUESTIONS,
  CITIZEN_FEEDBACK_LIMITS as LIMITS,
  type CitizenFeedbackQuestionKey,
} from '@social-contracts/shared/api-types';
import { apiErrorMessage } from '../../../core/api-error';
import { CurrentMunicipalityService } from '../../../core/current-municipality.service';
import { FeedbackService } from '../../../core/feedback.service';
import { CaptchaField } from '../../captcha/captcha-field';

/** Where a submission has got to. Drives the button and what sits below it. */
type SubmitState = 'idle' | 'sending' | 'sent' | 'failed';

/**
 * The dashboard's "Citizen feedback" tab: the author says which neighbourhood
 * they live in and what they do, answers each of `CITIZEN_FEEDBACK_QUESTIONS`
 * from its own labelled options, and may add a comment. Posted to
 * `POST /municipalities/:code/feedback`.
 *
 * The municipality is the dashboard's own `:code` and nothing else. It used
 * to be a picker that started empty, on the reasoning that somebody reading
 * Cape Town's dashboard may live in Kouga; the trouble was that it offered
 * the whole register, so feedback could be filed against a municipality the
 * account has no dashboard for. The form now names the municipality as fixed
 * text, so nobody can miss which town they are writing about, and to write
 * about another they open its dashboard. The API enforces the same rule
 * with `assertMunicipalityAccess`.
 *
 * No name or email fields, unlike the public contact form. The API takes the
 * author from the session and mails the team with their address as Reply-To,
 * so asking for either here would be asking for something it ignores.
 *
 * Limits and questions come from `libs/shared/api-types`, the same constants
 * the API validates against, so the form refuses what the server would refuse.
 */
@Component({
  selector: 'sc-dashboard-feedback-tab',
  imports: [CaptchaField, ReactiveFormsModule],
  templateUrl: './feedback-tab.html',
  styleUrl: './feedback-tab.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardFeedbackTab {
  private readonly formBuilder = inject(FormBuilder);
  private readonly feedback = inject(FeedbackService);
  private readonly current = inject(CurrentMunicipalityService);

  /**
   * The name to show beside the form, falling back to the code while the
   * stats that carry the name are still on their way, so the field is never
   * blank.
   */
  protected readonly municipalityName = computed(
    () => this.current.stats().header.name || this.current.code() || '',
  );

  protected readonly limits = LIMITS;
  protected readonly questions = CITIZEN_FEEDBACK_QUESTIONS;

  protected readonly state = signal<SubmitState>('idle');
  protected readonly errorMessage = signal('');
  protected readonly reference = signal('');
  /** The municipality the last successful submission was filed under. */
  protected readonly sentTo = signal('');

  protected readonly form = this.formBuilder.nonNullable.group({
    neighbourhood: [
      '',
      [
        Validators.required,
        Validators.minLength(LIMITS.neighbourhoodMin),
        Validators.maxLength(LIMITS.neighbourhoodMax),
      ],
    ],
    occupation: [
      '',
      [
        Validators.required,
        Validators.minLength(LIMITS.occupationMin),
        Validators.maxLength(LIMITS.occupationMax),
      ],
    ],
    ratings: this.formBuilder.group(
      Object.fromEntries(
        CITIZEN_FEEDBACK_QUESTIONS.map((q) => [
          q.key,
          new FormControl<number | null>(null, Validators.required),
        ]),
      ) as Record<CitizenFeedbackQuestionKey, FormControl<number | null>>,
    ),
    message: ['', Validators.maxLength(LIMITS.messageMax)],
    // Validated by `CaptchaField` itself, which knows whether there is a
    // widget to tick at all.
    captchaToken: [''],
  });

  protected showsError(name: 'neighbourhood' | 'occupation' | 'captchaToken'): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  /**
   * Touched alone, not dirty: the only way to dirty a rating is to pick one,
   * which is also what makes it valid, so the error appears after the author
   * has tabbed through a question or pressed Send.
   */
  protected showsRatingError(key: CitizenFeedbackQuestionKey): boolean {
    const control = this.form.controls.ratings.controls[key];
    return control.invalid && control.touched;
  }

  protected async onSubmit(): Promise<void> {
    if (this.state() === 'sending') {
      return;
    }

    // Read at the moment of sending rather than held in the form, so the
    // feedback goes to the dashboard on screen even if the tab was opened on
    // another one and the code has changed since.
    const code = this.current.code();
    const name = this.municipalityName();

    if (this.form.invalid || !code) {
      this.form.markAllAsTouched();
      return;
    }

    this.state.set('sending');
    this.errorMessage.set('');

    const { neighbourhood, occupation, ratings, message, captchaToken } =
      this.form.getRawValue();

    try {
      const created = await this.feedback.submit(code, {
        neighbourhood,
        occupation,
        // Every control is required, so none is null once the form is valid.
        ratings: ratings as Record<CitizenFeedbackQuestionKey, number>,
        message,
        captchaToken,
      });
      this.reference.set(created.id);
      this.sentTo.set(name);
      this.state.set('sent');
      this.form.reset();
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not send your feedback. Please check your connection and try again.',
        ),
      );
      this.state.set('failed');
      // Spent by the API's check even though the feedback was refused, so the
      // next attempt needs a fresh tick.
      this.form.controls.captchaToken.reset();
    }
  }

  /** Back to an empty form after a successful send. */
  protected writeAnother(): void {
    this.state.set('idle');
    this.reference.set('');
    this.sentTo.set('');
  }
}
