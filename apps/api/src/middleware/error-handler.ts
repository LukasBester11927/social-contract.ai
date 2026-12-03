import type { ApiErrorBody } from '@social-contracts/shared/api-types';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError, NotFoundError, TooManyRequestsError } from '../errors/http-error';

/** Terminal 404 handler. Mount after every route. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Cannot ${req.method} ${req.path}`));
};

function zodToDetails(error: ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '(root)';
    (details[key] ??= []).push(issue.message);
  }
  return details;
}

/**
 * What to answer for each error body-parser raises about a body it could not
 * read, by the error's `type`.
 *
 * They arrive as `http-errors` objects rather than `HttpError`, so they used to
 * fall through to the 500 branch: a malformed JSON body came back as
 * "Something went wrong" with an error-level log line, which anybody could
 * produce for free and which an alarm on 5xx would page somebody for.
 *
 * A `Map` rather than an object literal, so a `type` of `constructor` cannot
 * find something on the prototype.
 */
const BODY_ERRORS = new Map<string, { status: number; message: string }>([
  [
    'entity.parse.failed',
    { status: 400, message: 'The request body is not valid JSON' },
  ],
  ['entity.too.large', { status: 413, message: 'The request body is too large' }],
  [
    'request.aborted',
    { status: 400, message: 'The request was aborted before its body arrived' },
  ],
  [
    'request.size.invalid',
    { status: 400, message: 'The request body does not match its Content-Length' },
  ],
  [
    'encoding.unsupported',
    { status: 415, message: 'The request body uses an unsupported Content-Encoding' },
  ],
  [
    'charset.unsupported',
    { status: 415, message: 'The request body uses an unsupported charset' },
  ],
]);

/**
 * The `HttpError` to answer with for an error body-parser raised.
 *
 * `BAD_REQUEST` for all of them, with the status saying which kind: none is a
 * field a form can point at, and a code per status would be codes nothing
 * switches on.
 *
 * @returns Undefined for anything body-parser did not raise, which then goes
 *   through the handler unchanged.
 */
function fromBodyParser(error: unknown): HttpError | undefined {
  const type =
    typeof error === 'object' && error !== null && 'type' in error
      ? error.type
      : undefined;
  const known = typeof type === 'string' ? BODY_ERRORS.get(type) : undefined;

  return known && new HttpError(known.status, 'BAD_REQUEST', known.message);
}

/**
 * Express 5 forwards rejected async handlers here automatically, so route
 * handlers do not need their own try/catch.
 */
export const errorHandler: ErrorRequestHandler = (thrown, req, res, next) => {
  if (res.headersSent) {
    next(thrown);
    return;
  }

  const error: unknown = fromBodyParser(thrown) ?? thrown;

  const requestId = res.getHeader('x-request-id')?.toString() ?? '';

  if (error instanceof ZodError) {
    const body: ApiErrorBody = {
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        details: zodToDetails(error),
        requestId,
      },
    };
    req.log?.info({ err: error }, 'Request failed validation');
    res.status(422).json(body);
    return;
  }

  if (error instanceof HttpError) {
    // Rate limiting is only actionable if the client is told how long to wait.
    if (
      error instanceof TooManyRequestsError &&
      error.retryAfterSeconds !== undefined
    ) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }

    const body: ApiErrorBody = {
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
        requestId,
      },
    };
    // 4xx is a client problem, not an incident. Keep it out of the error log.
    const level = error.status >= 500 ? 'error' : 'info';
    req.log?.[level]({ err: error }, 'Request failed');
    res.status(error.status).json(body);
    return;
  }

  req.log?.error({ err: error }, 'Unhandled error');
  const body: ApiErrorBody = {
    error: {
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
      requestId,
    },
  };
  res.status(500).json(body);
};
