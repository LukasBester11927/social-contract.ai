import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Injectable, inject } from '@angular/core';
import type { ClientConfig } from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';

/** The part of Google's `grecaptcha` global this app calls. */
export interface Grecaptcha {
  render(
    container: HTMLElement,
    parameters: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ): number;
  reset(widgetId?: number): void;
}

/** The global `api.js` calls once it has loaded, named in its `onload` parameter. */
const READY_CALLBACK = 'scRecaptchaReady';

/**
 * Loads reCAPTCHA v2 and says which site key to render it with.
 *
 * Both happen on demand, the first time a form with a captcha is drawn, so a
 * visitor who never opens the contact page never downloads Google's script.
 * Each is memoised, and forgotten again if it fails, so a dropped connection
 * on the first attempt does not leave every later form without a widget.
 */
@Injectable({ providedIn: 'root' })
export class CaptchaService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);

  private siteKeyRequest?: Promise<string | null>;
  private scriptRequest?: Promise<Grecaptcha>;

  /**
   * The site key from `GET /config`.
   *
   * @returns Null when the API has no captcha configured, which is the
   *   signal to draw no widget at all.
   * @throws HttpErrorResponse When the config cannot be fetched.
   */
  siteKey(): Promise<string | null> {
    this.siteKeyRequest ??= firstValueFrom(this.http.get<ClientConfig>('/config')).then(
      (config) => config.recaptchaSiteKey,
      (error: unknown) => {
        this.siteKeyRequest = undefined;
        throw error;
      },
    );

    return this.siteKeyRequest;
  }

  /**
   * Google's `grecaptcha`, once `api.js` has loaded.
   *
   * `render=explicit` stops the script hunting the page for `.g-recaptcha`
   * elements by itself. Angular draws the form after the script may already
   * have looked, so the component renders its own widget instead.
   *
   * @throws Error When the script fails to load, which is usually a content
   *   blocker or a network that cannot reach google.com.
   */
  load(): Promise<Grecaptcha> {
    this.scriptRequest ??= new Promise<Grecaptcha>((resolve, reject) => {
      const window = this.document.defaultView as
        (Window & { grecaptcha?: Grecaptcha; [READY_CALLBACK]?: () => void }) | null;

      if (!window) {
        reject(new Error('reCAPTCHA needs a browser window'));
        return;
      }

      window[READY_CALLBACK] = () => {
        if (window.grecaptcha) {
          resolve(window.grecaptcha);
        } else {
          reject(new Error('reCAPTCHA loaded without defining grecaptcha'));
        }
      };

      const script = this.document.createElement('script');
      script.src = `https://www.google.com/recaptcha/api.js?render=explicit&onload=${READY_CALLBACK}&hl=en`;
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        script.remove();
        reject(new Error('reCAPTCHA failed to load'));
      };
      this.document.head.appendChild(script);
    }).catch((error: unknown) => {
      this.scriptRequest = undefined;
      throw error;
    });

    return this.scriptRequest;
  }
}
