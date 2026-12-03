import { describe, expect, it } from 'vitest';
import { isApiErrorBody } from './api-error';

describe('isApiErrorBody', () => {
  it('accepts a well-formed error body', () => {
    expect(
      isApiErrorBody({
        error: { code: 'NOT_FOUND', message: 'Nope', requestId: 'abc' },
      }),
    ).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isApiErrorBody(null)).toBe(false);
    expect(isApiErrorBody({})).toBe(false);
    expect(isApiErrorBody({ error: { code: 'NOT_FOUND' } })).toBe(false);
  });
});
