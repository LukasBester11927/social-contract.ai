import { describe, expect, it } from 'vitest';
import { endMonth, monthRange } from './period-range';

describe('monthRange', () => {
  it('names a single month once', () => {
    expect(monthRange('2026-02-01', '2026-02-28')).toBe('Feb 2026');
  });

  it('shares the year between months inside one year', () => {
    expect(monthRange('2025-06-01', '2025-07-30')).toBe('Jun - Jul 2025');
  });

  it('reads a month entered as running to the 1st of the next as that month', () => {
    expect(monthRange('2026-09-01', '2026-10-01')).toBe('Sep 2026');
    expect(monthRange('2026-08-01', '2026-10-01')).toBe('Aug - Sep 2026');
  });

  it('gives both years to a range across the new year', () => {
    expect(monthRange('2024-07-01', '2025-06-30')).toBe('Jul 2024 - Jun 2025');
  });
});

describe('endMonth', () => {
  it('counts an end on the 1st as the month before', () => {
    expect(endMonth('2026-10-01')).toBe('2026-09');
    expect(endMonth('2026-01-01')).toBe('2025-12');
  });

  it('keeps any other end in its own month', () => {
    expect(endMonth('2025-06-30')).toBe('2025-06');
  });
});
