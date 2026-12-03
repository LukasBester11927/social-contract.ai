import { describe, expect, it } from 'vitest';
import { isYearLong, monthWindow, periodLabel, withinWindow } from './period-range';

describe('periodLabel', () => {
  it('names a period by its own dates, a financial year included', () => {
    expect(periodLabel('2024-07-01', '2025-06-30')).toBe('2024-07-01 to 2025-06-30');
  });
});

describe('isYearLong', () => {
  it('counts a financial year and a calendar year as a year', () => {
    expect(isYearLong('2024-07-01', '2025-06-30')).toBe(true);
    expect(isYearLong('2028-01-01', '2028-12-31')).toBe(true);
  });

  it('counts a month or two as part of a year', () => {
    expect(isYearLong('2025-06-01', '2025-07-30')).toBe(false);
    expect(isYearLong('2026-02-01', '2026-02-28')).toBe(false);
  });
});

describe('monthWindow', () => {
  it('runs from the 1st of the first month to the last of the second', () => {
    expect(monthWindow('2024-02', '2024-02')).toEqual({
      start: '2024-02-01',
      end: '2024-02-29',
    });
  });
});

describe('withinWindow', () => {
  const september = monthWindow('2026-09', '2026-09');

  it('keeps a month entered as running to the 1st of the next', () => {
    expect(withinWindow({ start: '2026-09-01', end: '2026-10-01' }, september)).toBe(
      true,
    );
  });

  it('leaves out a period that only partly falls inside', () => {
    expect(
      withinWindow(
        { start: '2025-07-01', end: '2026-06-30' },
        monthWindow('2026-04', '2026-06'),
      ),
    ).toBe(false);
  });
});
