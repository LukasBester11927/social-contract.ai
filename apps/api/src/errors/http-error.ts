import type { ApiErrorCode } from '@social-contracts/shared/api-types';

/**
 * Throw one of these (or a subclass) from anywhere in a request. The error
 * handler turns it into the shared `ApiErrorBody` shape. Anything that is not
 * an `HttpError` is treated as an unexpected fault and reported as INTERNAL
 * with its message withheld from the client.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends HttpError {
  constructor(message = 'Bad request', details?: Record<string, string[]>) {
    super(400, 'BAD_REQUEST', message, details);
  }
}

export class ValidationError extends HttpError {
  constructor(details: Record<string, string[]>, message = 'Validation failed') {
    super(422, 'VALIDATION_FAILED', message, details);
  }
}

export class UnauthenticatedError extends HttpError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHENTICATED', message);
  }
}

/**
 * A valid token for an account an admin has since suspended.
 *
 * A 401 rather than a 403: the session is what has ended, and every client
 * already treats a 401 as "you are signed out". Only ever thrown to the
 * holder of a working token, who is the account's owner, so saying
 * "suspended" here gives away nothing that login's deliberately vague
 * answer is protecting.
 */
export class AccountDisabledError extends HttpError {
  constructor(message = 'This account has been suspended') {
    super(401, 'ACCOUNT_DISABLED', message);
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = 'You do not have access to this resource') {
    super(403, 'FORBIDDEN', message);
  }
}

/**
 * Signed in, but the address is still unconfirmed.
 *
 * A 403 rather than a 401: the credentials are good and re-authenticating
 * would change nothing, which is exactly what a 401 invites a client to try.
 * The distinct code is the useful part, because the one action that does help
 * is to go and click the link.
 */
export class EmailNotVerifiedError extends HttpError {
  constructor(message = 'Confirm your email address to use this') {
    super(403, 'EMAIL_NOT_VERIFIED', message);
  }
}

/**
 * The captcha did not pass. A 400 rather than a 422: nothing in the form is
 * wrong, and a fresh tick is all it takes.
 */
export class CaptchaFailedError extends HttpError {
  constructor(message = 'Please confirm you are not a robot and try again.') {
    super(400, 'CAPTCHA_FAILED', message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends HttpError {
  constructor(message = 'Resource already exists') {
    super(409, 'CONFLICT', message);
  }
}

export class TooManyRequestsError extends HttpError {
  /** Seconds the client should wait. Surfaced as the `Retry-After` header. */
  readonly retryAfterSeconds?: number;

  constructor(
    message = 'Too many attempts. Please try again later.',
    retryAfterSeconds?: number,
  ) {
    super(429, 'RATE_LIMITED', message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * A dependency the request cannot do without is down, so nothing was done.
 *
 * Distinct from a 500 because the message is shown: the caller did nothing
 * wrong and trying again later is the right advice.
 */
export class ServiceUnavailableError extends HttpError {
  constructor(message = 'The service is temporarily unavailable. Please try again.') {
    super(503, 'SERVICE_UNAVAILABLE', message);
  }
}
