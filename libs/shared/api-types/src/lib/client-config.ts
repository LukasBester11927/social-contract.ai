/**
 * What `GET /config` tells the web app about the deployment it is talking to.
 *
 * Served rather than compiled in, because these differ per environment and
 * one web build serves all of them. Public by definition: nothing goes here
 * that a visitor could not read off the page anyway.
 */
export interface ClientConfig {
  /**
   * The reCAPTCHA v2 site key the contact and feedback forms render with.
   * Null when the API has no captcha configured, in which case the forms show
   * no widget and the API accepts the submission without one, which only
   * happens outside production.
   */
  recaptchaSiteKey: string | null;
}
