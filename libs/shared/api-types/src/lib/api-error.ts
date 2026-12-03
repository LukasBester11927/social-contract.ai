/**
 * Every non-2xx response from the API uses this shape. Keeping it in a shared
 * lib means the Angular error interceptor and the Express error handler cannot
 * drift apart.
 */
export interface ApiErrorBody {
  error: {
    /** Stable, machine-readable code. Safe to switch on in the client. */
    code: ApiErrorCode;
    /** Human-readable message. Safe to show to end users. */
    message: string;
    /** Field-level detail, keyed by dotted path (e.g. `address.city`). */
    details?: Record<string, string[]>;
    /** Correlates the response with the API logs. */
    requestId: string;
  };
}

export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  /**
   * The token is genuine but the account has been suspended since it was
   * issued. A 401 like UNAUTHENTICATED, because the session is over, with its
   * own code so a client can end it at once rather than try a refresh that
   * will only be refused, and tell the visitor why they were signed out.
   */
  'ACCOUNT_DISABLED',
  'FORBIDDEN',
  /**
   * Signed in, but the address has not been confirmed. Its own code rather
   * than a plain FORBIDDEN so a client can send the visitor to the verify
   * screen instead of showing them a dead end they cannot act on.
   */
  'EMAIL_NOT_VERIFIED',
  'NOT_FOUND',
  'CONFLICT',
  /**
   * The captcha token was missing, expired, already spent or refused by
   * Google. Its own code so a form can reset the widget and ask for another
   * tick rather than treating it like a field it can point at.
   */
  'CAPTCHA_FAILED',
  'RATE_LIMITED',
  'INTERNAL',
  /**
   * Something the request depends on, such as the bucket an import's file is
   * backed up to, could not be reached. Nothing was written, and the same
   * request may succeed later.
   */
  'SERVICE_UNAVAILABLE',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const error = (value as ApiErrorBody).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof error.code === 'string' &&
    typeof error.message === 'string'
  );
}
