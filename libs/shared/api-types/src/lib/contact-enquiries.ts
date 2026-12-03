/**
 * What the contact form posts.
 *
 * Municipalities are named by demarcation code here, never by id. Ids are
 * internal, and putting one in a form means the browser has to know it.
 */
export interface ContactEnquiryRequest {
  fullName: string;
  email: string;
  phone?: string;
  organisation?: string;
  subject?: string;
  message: string;
  /** `general`, `data`, `media` or `partnership`. */
  enquiryType?: string;
  /** Set when the enquiry is about one municipality in particular. */
  municipalityCode?: string;
  /** The page the form was on, so enquiries can be routed by where they came from. */
  sourcePage?: string;
  /** Must be true. It is the lawful basis for keeping the details above. */
  consentGiven: boolean;
  /**
   * The reCAPTCHA widget's token. Single use, so a resubmission needs a fresh
   * tick. Empty only when `ClientConfig.recaptchaSiteKey` is null.
   */
  captchaToken: string;
}

/**
 * A reference the submitter can quote, and nothing more. There is no reason
 * to read back text the caller just sent us.
 */
export interface ContactEnquiryResponse {
  id: string;
  createdAt: string;
}
