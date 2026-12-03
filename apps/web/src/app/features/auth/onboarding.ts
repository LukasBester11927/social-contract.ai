import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AUDIENCES,
  AUDIENCE_LABELS,
  DATA_USES,
  DISCOVERY_SOURCES,
  INDUSTRIES,
  PRIMARY_ROLES,
  type Audience,
} from '@social-contracts/shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { ProfileService } from '../../core/profile.service';
import { BrandMark } from '../../layout/brand/brand-mark';

/**
 * The profiling form, shown once between verifying an address and reaching the
 * dashboard.
 *
 * Every field is required and there is no way past it: `onboardedGuard` sends
 * a verified account back here until the form is saved. That is a deliberate
 * choice about a form whose whole purpose is the answers, and it is why the
 * screen carries no close control, unlike the verify screen before it.
 *
 * The dropdowns are built from the shared constants rather than a fetch. They
 * are the same values the API validates against, so a list that changes moves
 * on both sides in one commit and there is no request to wait for before the
 * form can be drawn.
 */
@Component({
  selector: 'sc-onboarding',
  imports: [BrandMark, ReactiveFormsModule],
  templateUrl: './onboarding.html',
  styleUrl: './onboarding.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Onboarding {
  private readonly formBuilder = inject(FormBuilder);
  private readonly profile = inject(ProfileService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly year = new Date().getFullYear();

  protected readonly audiences = AUDIENCES;
  protected readonly audienceLabels = AUDIENCE_LABELS;
  protected readonly industries = INDUSTRIES;
  protected readonly primaryRoles = PRIMARY_ROLES;
  protected readonly dataUses = DATA_USES;
  protected readonly discoverySources = DISCOVERY_SOURCES;

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal('');

  protected readonly form = this.formBuilder.nonNullable.group({
    audience: ['' as Audience | '', Validators.required],
    industry: ['', Validators.required],
    primaryRole: ['', Validators.required],
    dataUse: ['', Validators.required],
    discoverySource: ['', Validators.required],
  });

  protected showsError(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected chooseAudience(audience: Audience): void {
    this.form.controls.audience.setValue(audience);
    // Marked by hand because these are buttons, not native inputs: without it
    // the group never becomes touched and its error never shows.
    this.form.controls.audience.markAsTouched();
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

    const answers = this.form.getRawValue();

    try {
      await this.profile.save({
        audience: answers.audience as Audience,
        industry: answers.industry as (typeof INDUSTRIES)[number],
        primaryRole: answers.primaryRole as (typeof PRIMARY_ROLES)[number],
        dataUse: answers.dataUse as (typeof DATA_USES)[number],
        discoverySource: answers.discoverySource as (typeof DISCOVERY_SOURCES)[number],
      });

      // The session payload still says this account has not onboarded, and
      // `onboardedGuard` reads it. Without the refresh the guard bounces them
      // straight back to this form they have just completed.
      await this.auth.refresh();
      await this.router.navigateByUrl('/dashboard');
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(
          error,
          'We could not save your answers. Please check your connection and try again.',
        ),
      );
      this.submitting.set(false);
    }
  }
}
