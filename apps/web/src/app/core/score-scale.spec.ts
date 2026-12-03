import { describe, expect, it } from 'vitest';
import {
  bandColour,
  bandDisplayRange,
  bandForScore,
  toDisplayScore,
} from './score-scale';

/** Only the fields `bandDisplayRange` reads. */
function band(minScore: number, maxScore: number) {
  return {
    id: 'id',
    code: 'code',
    name: 'name',
    description: null,
    minScore,
    maxScore,
    colourToken: 'green-500',
  };
}

describe('toDisplayScore', () => {
  it('scales the stored value by ten', () => {
    expect(toDisplayScore(6.8)).toBe(68);
    expect(toDisplayScore(10)).toBe(100);
    expect(toDisplayScore(0)).toBe(0);
  });
});

describe('bandDisplayRange', () => {
  it('floors the upper bound so bands do not overlap', () => {
    expect(bandDisplayRange(band(7.5, 8.49))).toBe('75 to 84');
    expect(bandDisplayRange(band(8.5, 10))).toBe('85 to 100');
    expect(bandDisplayRange(band(0, 5.99))).toBe('0 to 59');
  });
});

describe('bandColour', () => {
  it('returns the theme variable for a known colour token', () => {
    expect(bandColour('amber-500')).toBe('var(--sc-band-amber-500)');
  });

  it('falls back to the brand blue for a token the theme does not define', () => {
    expect(bandColour('purple-400')).toBe('var(--sc-blue-600)');
  });
});

describe('bandForScore', () => {
  const bands = [band(0, 5.99), band(7.5, 8.49), band(6, 7.49), band(8.5, 10)].map(
    (b, i) => ({ ...b, code: ['at_risk', 'strong', 'functional', 'exceptional'][i] }),
  );

  it('takes the highest band the score reaches, whatever order the bands arrive in', () => {
    expect(bandForScore(8, bands)?.code).toBe('strong');
    expect(bandForScore(7.5, bands)?.code).toBe('strong');
    expect(bandForScore(6, bands)?.code).toBe('functional');
    expect(bandForScore(5.99, bands)?.code).toBe('at_risk');
  });

  it('does not lose a score that falls between one maximum and the next minimum', () => {
    expect(bandForScore(8.495, bands)?.code).toBe('strong');
  });

  it('has no band for a missing score or before the bands have loaded', () => {
    expect(bandForScore(null, bands)).toBeUndefined();
    expect(bandForScore(8, [])).toBeUndefined();
  });
});
