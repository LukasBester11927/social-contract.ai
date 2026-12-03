import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from './api-error';

const FALLBACK = 'We could not send your message.';

describe('apiErrorMessage', () => {
  it('shows the message the API sent', () => {
    const error = new HttpErrorResponse({
      status: 429,
      error: {
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many enquiries from this address. Please try again later.',
          requestId: 'abc',
        },
      },
    });

    expect(apiErrorMessage(error, FALLBACK)).toBe(
      'Too many enquiries from this address. Please try again later.',
    );
  });

  it('falls back when the response body is not an ApiErrorBody', () => {
    const error = new HttpErrorResponse({ status: 502, error: '<html>Bad gateway' });
    expect(apiErrorMessage(error, FALLBACK)).toBe(FALLBACK);
  });

  it('falls back on a network failure, where there is no response at all', () => {
    const error = new HttpErrorResponse({
      status: 0,
      error: new ProgressEvent('error'),
    });
    expect(apiErrorMessage(error, FALLBACK)).toBe(FALLBACK);
  });

  it('falls back on anything that is not an HTTP error', () => {
    expect(apiErrorMessage(new Error('boom'), FALLBACK)).toBe(FALLBACK);
  });
});
