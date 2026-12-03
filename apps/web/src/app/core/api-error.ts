import { HttpErrorResponse } from '@angular/common/http';
import { isApiErrorBody, type ApiErrorBody } from '@social-contracts/shared/api-types';

/**
 * The message the API sent, or a fallback.
 *
 * The API guarantees `error.message` is safe to show a visitor: the error
 * handler in `apps/api/src/errors` withholds the message on anything it did
 * not throw deliberately and sends "Internal server error" instead. So the
 * fallback here is for the cases that never reach the API at all, a dropped
 * connection or a CORS failure, where `error` is a `ProgressEvent` and there
 * is nothing to read.
 *
 * @param fallback Shown when the response carries no `ApiErrorBody`. Write it
 *   for the specific action that failed, not as "Something went wrong".
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof HttpErrorResponse) || !isApiErrorBody(error.error)) {
    return fallback;
  }

  // `HttpErrorResponse.error` is the response body, and the body is
  // `{ error: { code, message } }`. Hence the two hops.
  const body: ApiErrorBody = error.error;
  return body.error.message;
}
