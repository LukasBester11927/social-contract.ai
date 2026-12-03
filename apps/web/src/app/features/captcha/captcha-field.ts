import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  afterNextRender,
  forwardRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ControlValueAccessor,
  type ValidationErrors,
  type Validator,
} from '@angular/forms';
import { CaptchaService, type Grecaptcha } from '../../core/captcha.service';

/** Where the widget has got to. `off` means the API has no captcha configured. */
type CaptchaStatus = 'loading' | 'ready' | 'off' | 'failed';

/**
 * The reCAPTCHA v2 checkbox as a form control. Its value is the token, empty
 * until the box is ticked and again once the token expires.
 *
 * A control rather than a widget the form reads on submit, so the form's own
 * validity covers it. It validates itself: `{ captcha: true }` until ticked,
 * `{ captchaUnavailable: true }` when the script would not load, and valid
 * with no token at all when the API serves no site key, which only happens
 * outside production.
 *
 * Resetting the control resets the widget. A token is spent by the API's
 * check whether the submission then succeeds or not, so the form resets this
 * control after every attempt, and the visitor ticks again.
 *
 * The app is zoneless and Google's callbacks arrive from its iframe, outside
 * anything Angular watches, so every change here ends in `markForCheck`.
 * Without it the form's "please tick the box" message outlives the tick.
 */
@Component({
  selector: 'sc-captcha',
  template: `
    @if (status() === 'failed') {
      <p class="sc-error" role="alert">
        The captcha could not load. Check your connection, or allow google.com if you
        use a content blocker, then reload the page.
      </p>
    }
    <div #host [class.captcha--reserved]="status() === 'loading'"></div>
  `,
  styles: `
    :host {
      display: block;
    }

    /* The widget's own size, held while it loads so the button below does not jump. */
    .captcha--reserved {
      min-height: 78px;
    }
  `,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CaptchaField),
      multi: true,
    },
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => CaptchaField),
      multi: true,
    },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptchaField implements ControlValueAccessor, Validator {
  private readonly captcha = inject(CaptchaService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');

  protected readonly status = signal<CaptchaStatus>('loading');

  private grecaptcha: Grecaptcha | null = null;
  private widgetId: number | null = null;
  private token = '';

  private onChange: (token: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  private onValidatorChange: () => void = () => undefined;

  constructor() {
    // After render, because Google needs the host element in the document.
    afterNextRender(() => void this.start());
  }

  writeValue(value: string | null): void {
    // The form only ever writes an empty value, on reset. A widget that still
    // shows a tick for a spent token would let the next submit go without one.
    if (!value && this.token && this.grecaptcha && this.widgetId !== null) {
      this.grecaptcha.reset(this.widgetId);
    }
    this.token = value ?? '';
  }

  registerOnChange(fn: (token: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  registerOnValidatorChange(fn: () => void): void {
    this.onValidatorChange = fn;
  }

  validate(): ValidationErrors | null {
    switch (this.status()) {
      case 'off':
        return null;
      case 'failed':
        return { captchaUnavailable: true };
      default:
        return this.token ? null : { captcha: true };
    }
  }

  private async start(): Promise<void> {
    try {
      const siteKey = await this.captcha.siteKey();

      if (!siteKey) {
        this.settle('off');
        return;
      }

      this.grecaptcha = await this.captcha.load();
      this.widgetId = this.grecaptcha.render(this.host().nativeElement, {
        sitekey: siteKey,
        callback: (token) => this.update(token),
        'expired-callback': () => this.update(''),
        'error-callback': () => this.update(''),
      });
      this.settle('ready');
    } catch {
      this.settle('failed');
    }
  }

  private settle(status: CaptchaStatus): void {
    this.status.set(status);
    this.onValidatorChange();
    this.changeDetector.markForCheck();
  }

  private update(token: string): void {
    this.token = token;
    this.onChange(token);
    this.onTouched();
    this.changeDetector.markForCheck();
  }
}
