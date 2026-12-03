import { env } from '../config/env';
import { logger } from '../config/logger';

/** Answers whether a captcha token the browser handed in is a real tick. */
export interface CaptchaVerifier {
  /**
   * @param token What the widget's callback produced. Empty when the form
   *   was sent without one.
   * @param remoteIp The caller's address, passed on so Google can weigh it.
   * @returns False for a missing, expired, reused or refused token.
   * @throws Error When the answer cannot be had at all, such as Google being
   *   unreachable or no keys being configured in production.
   */
  verify(token: string, remoteIp: string | undefined): Promise<boolean>;
}

const SITEVERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';

/**
 * Google's published test secret, which passes every token.
 *
 * Right for development and for the full Docker stack run locally. In front
 * of real traffic it is no captcha at all, and the widget's red "for testing
 * purposes only" banner is the only other sign of it.
 */
const GOOGLE_TEST_SECRET = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';

/** The fields of a siteverify answer this code reads. */
interface SiteverifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

/**
 * Asks Google's siteverify endpoint.
 *
 * A v2 token is good for one check and two minutes, so a form that fails for
 * any other reason has to have the widget ticked again. That is the web side's
 * job; this answers `timeout-or-duplicate` as a plain false.
 *
 * The five second timeout is there because the form waits on it. Google is
 * normally a few hundred milliseconds away, and a request held open for the
 * default two minutes would look like the form had hung.
 */
export class RecaptchaVerifier implements CaptchaVerifier {
  constructor(private readonly secret: string) {}

  async verify(token: string, remoteIp: string | undefined): Promise<boolean> {
    if (!token) {
      return false;
    }

    const form = new URLSearchParams({ secret: this.secret, response: token });
    if (remoteIp) {
      form.set('remoteip', remoteIp);
    }

    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      throw new Error(`reCAPTCHA siteverify answered ${response.status}`);
    }

    const answer = (await response.json()) as SiteverifyResponse;
    const codes = answer['error-codes'] ?? [];

    // The visitor cannot fix either of these, and both mean every submission
    // from now on fails, so they are worth an error rather than a quiet false.
    if (
      codes.includes('invalid-input-secret') ||
      codes.includes('missing-input-secret')
    ) {
      logger.error({ codes }, 'reCAPTCHA refused the configured secret key');
    }

    return answer.success === true;
  }
}

/** Development and test with no keys: every token passes, including none. */
export class AcceptingVerifier implements CaptchaVerifier {
  async verify(): Promise<boolean> {
    return true;
  }
}

/**
 * Production with no keys.
 *
 * Throws rather than passing, for the reason `UnconfiguredMailer` does: a
 * form that quietly stopped checking is worse than one that visibly stopped
 * working, and nobody would notice the first until the inbox filled with spam.
 */
export class UnconfiguredVerifier implements CaptchaVerifier {
  async verify(): Promise<boolean> {
    logger.error('Refusing a submission: RECAPTCHA_SECRET_KEY is not configured');
    throw new Error('No captcha provider is configured');
  }
}

let cached: CaptchaVerifier | undefined;

/**
 * The captcha verifier for this process.
 *
 * @returns `RecaptchaVerifier` when a secret is configured. Otherwise one
 *   that accepts everything in development and test, and one that throws in
 *   production.
 */
export function captcha(): CaptchaVerifier {
  if (cached) {
    return cached;
  }

  const config = env();

  if (config.RECAPTCHA_SECRET_KEY) {
    if (
      config.NODE_ENV === 'production' &&
      config.RECAPTCHA_SECRET_KEY === GOOGLE_TEST_SECRET
    ) {
      logger.warn(
        "RECAPTCHA_SECRET_KEY is Google's test key, which passes every token. Fine for a local stack, not for real traffic.",
      );
    }
    cached = new RecaptchaVerifier(config.RECAPTCHA_SECRET_KEY);
  } else {
    cached =
      config.NODE_ENV === 'production'
        ? new UnconfiguredVerifier()
        : new AcceptingVerifier();
  }

  return cached;
}

/**
 * Swap the verifier. Tests use this to decide what a token is worth.
 *
 * @param replacement The stand-in, or undefined to fall back to `captcha`'s
 *   own choice on the next call.
 */
export function setCaptchaVerifier(replacement: CaptchaVerifier | undefined): void {
  cached = replacement;
}
