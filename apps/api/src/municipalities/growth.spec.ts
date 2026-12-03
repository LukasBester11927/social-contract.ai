import { describe, expect, it } from 'vitest';
import {
  comparisonPeriod,
  growthBasisFor,
  spanMonths,
  type ScoredPeriod,
} from './growth';

function period(
  id: string,
  start: string,
  end: string,
  score: number | null = 6,
): ScoredPeriod {
  return { id, label: `${start} to ${end}`, start, end, score };
}

const FY24 = period('fy24', '2023-07-01', '2024-06-30');
const FY25 = period('fy25', '2024-07-01', '2025-06-30');
const JUL = period('jul', '2025-07-01', '2025-08-01');
const AUG = period('aug', '2025-08-01', '2025-09-01');
const SEP = period('sep', '2025-09-01', '2025-09-30');
const AUG_LAST_YEAR = period('aug24', '2024-08-01', '2024-08-31');

describe('spanMonths', () => {
  it('counts both ends', () => {
    expect(spanMonths('2025-07-01', '2026-06-30')).toBe(12);
    expect(spanMonths('2025-09-01', '2025-09-30')).toBe(1);
  });

  it('files an end on the 1st under the month before', () => {
    expect(spanMonths('2025-09-01', '2025-10-01')).toBe(1);
  });
});

describe('growthBasisFor', () => {
  it('is monthly under twelve months and annual from twelve', () => {
    expect(growthBasisFor({ start: '2025-01-01', end: '2025-11-30' })).toBe('monthly');
    expect(growthBasisFor({ start: '2025-01-01', end: '2025-12-31' })).toBe('annual');
  });
});

describe('comparisonPeriod', () => {
  const all = [FY24, FY25, JUL, AUG, SEP, AUG_LAST_YEAR];

  it('compares a month with the one before it, the shared boundary day allowed', () => {
    expect(comparisonPeriod('monthly', AUG, all)?.id).toBe('jul');
    expect(comparisonPeriod('monthly', SEP, all)?.id).toBe('aug');
  });

  it('never calls a year the previous month', () => {
    expect(comparisonPeriod('monthly', JUL, [FY25])).toBeNull();
    expect(comparisonPeriod('monthly', FY25, all)).toBeNull();
  });

  it('skips a period with no stored score', () => {
    const unscored = period('aug', AUG.start, AUG.end, null);
    expect(comparisonPeriod('monthly', SEP, [JUL, unscored])?.id).toBe('jul');
  });

  it('compares a year with the year before it', () => {
    expect(comparisonPeriod('annual', FY25, all)?.id).toBe('fy24');
  });

  it('compares a month with the same month a year earlier, not with a year', () => {
    expect(comparisonPeriod('annual', AUG, all)?.id).toBe('aug24');
    expect(comparisonPeriod('annual', JUL, all)).toBeNull();
  });
});
