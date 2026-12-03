import { describe, expect, it } from 'vitest';
import { TooManyRequestsError } from './http-error';

describe('TooManyRequestsError', () => {
  it('maps to the RATE_LIMITED code already in API_ERROR_CODES', () => {
    const error = new TooManyRequestsError();
    expect(error.status).toBe(429);
    expect(error.code).toBe('RATE_LIMITED');
  });

  it('carries retryAfterSeconds for the Retry-After header', () => {
    expect(new TooManyRequestsError('slow down', 900).retryAfterSeconds).toBe(900);
  });

  it('leaves retryAfterSeconds undefined when not supplied', () => {
    expect(new TooManyRequestsError().retryAfterSeconds).toBeUndefined();
  });
});
