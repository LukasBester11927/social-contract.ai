import type { RequestHandler } from 'express';
import { captcha } from '../captcha/captcha';
import { CaptchaFailedError } from '../errors/http-error';

/**
 * Require a passing captcha token in `captchaToken` on the JSON body.
 *
 * In the body rather than a header so the request types in
 * `libs/shared/api-types` say it is there. The route's own schema never sees
 * it: Zod objects strip keys they do not name, so nothing downstream has to
 * know a captcha was involved.
 *
 * Mount it after `requireAuth` and `requireVerified` where a route has them.
 * A token is spent by checking it, and there is no sense spending one, or a
 * request to Google, on a caller who was going to be turned away anyway.
 *
 * @throws CaptchaFailedError When the token is missing or does not pass.
 * @throws Error When the verifier cannot answer at all, which the error
 *   handler turns into a 500. Failing open there would switch the captcha off
 *   every time Google was slow.
 */
export const requireCaptcha: RequestHandler = async (req, _res, next) => {
  const body: unknown = req.body;
  const token =
    typeof body === 'object' &&
    body !== null &&
    'captchaToken' in body &&
    typeof body.captchaToken === 'string'
      ? body.captchaToken
      : '';

  // A real token is a couple of thousand characters at most. Anything far
  // longer is not worth forwarding to Google.
  if (token.length > 4096 || !(await captcha().verify(token, req.ip))) {
    throw new CaptchaFailedError();
  }

  next();
};
