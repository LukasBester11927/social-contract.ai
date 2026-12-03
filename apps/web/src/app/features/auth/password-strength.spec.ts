import { describe, expect, it } from 'vitest';
import { passwordStrength } from './password-strength';

describe('passwordStrength', () => {
  it('draws an empty bar for an empty box', () => {
    const reading = passwordStrength('');

    expect(reading.label).toBe('Weak');
    expect(reading.fill).toBe(0);
  });

  it('never rates a password the API would reject above weak', () => {
    // Eleven characters across all four classes. Varied, and still one short
    // of the minimum, so calling it anything else would promise something the
    // server is about to refuse.
    expect(passwordStrength('Ab3!Ab3!Ab3').level).toBe('weak');
    expect(passwordStrength('a'.repeat(11)).level).toBe('weak');
  });

  it('creeps forward while a short password is being typed', () => {
    expect(passwordStrength('abcd').fill).toBeGreaterThan(passwordStrength('ab').fill);
  });

  it('accepts length on its own past the minimum', () => {
    // All lower case, no digits: exactly what NIST says not to punish.
    expect(passwordStrength('correcthorsebatterystaple').level).toBe('good');
  });

  it('reserves strong for length and variety together', () => {
    expect(passwordStrength('twelvechars1').level).toBe('fair');
    expect(passwordStrength('a-much-longer-one-99').level).toBe('strong');
    expect(passwordStrength('a-much-longer-one-99').fill).toBe(1);
  });
});
