import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptchaService, type Grecaptcha } from '../../core/captcha.service';
import { CaptchaField } from './captcha-field';

@Component({
  selector: 'sc-test-form',
  imports: [CaptchaField, ReactiveFormsModule],
  template: '<sc-captcha [formControl]="control" />',
})
class TestForm {
  readonly control = new FormControl('', { nonNullable: true });
}

/** What the widget hands its callbacks to, so a test can tick the box. */
let callbacks: Parameters<Grecaptcha['render']>[1];
const grecaptcha = {
  render: vi.fn((_host: HTMLElement, parameters: typeof callbacks) => {
    callbacks = parameters;
    return 7;
  }),
  reset: vi.fn(),
};

/** Mount the form against a stubbed service and let the widget settle. */
async function mount(service: Partial<CaptchaService>) {
  TestBed.configureTestingModule({
    imports: [TestForm],
    providers: [{ provide: CaptchaService, useValue: service }],
  });

  const fixture = TestBed.createComponent(TestForm);
  fixture.detectChanges();
  await fixture.whenStable();

  return fixture;
}

describe('CaptchaField', () => {
  beforeEach(() => {
    grecaptcha.render.mockClear();
    grecaptcha.reset.mockClear();
  });

  it('is invalid until the box is ticked, and holds the token once it is', async () => {
    const fixture = await mount({
      siteKey: async () => 'site-key',
      load: async () => grecaptcha,
    });
    const { control } = fixture.componentInstance;

    expect(grecaptcha.render.mock.calls[0][1].sitekey).toBe('site-key');
    expect(control.hasError('captcha')).toBe(true);

    callbacks.callback('token');

    expect(control.value).toBe('token');
    expect(control.valid).toBe(true);
    expect(control.touched).toBe(true);
  });

  it('goes back to invalid when the token expires', async () => {
    const fixture = await mount({
      siteKey: async () => 'site-key',
      load: async () => grecaptcha,
    });
    const { control } = fixture.componentInstance;

    callbacks.callback('token');
    callbacks['expired-callback']();

    expect(control.value).toBe('');
    expect(control.hasError('captcha')).toBe(true);
  });

  it('resets the widget when the form resets the control', async () => {
    const fixture = await mount({
      siteKey: async () => 'site-key',
      load: async () => grecaptcha,
    });

    callbacks.callback('token');
    fixture.componentInstance.control.reset();

    expect(grecaptcha.reset).toHaveBeenCalledWith(7);
  });

  it('asks for nothing when the API has no site key', async () => {
    const load = vi.fn();
    const fixture = await mount({ siteKey: async () => null, load });

    expect(fixture.componentInstance.control.valid).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it('says so, and stays invalid, when the script will not load', async () => {
    const fixture = await mount({
      siteKey: async () => 'site-key',
      load: async () => {
        throw new Error('blocked');
      },
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.control.hasError('captchaUnavailable')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('could not load');
  });
});
