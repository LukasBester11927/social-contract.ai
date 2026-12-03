import { describe, expect, it } from 'vitest';
import { composeTrend, monthSpan, type TrendScoreRow } from './trend';

const WC = 'province-wc';
const EC = 'province-ec';

function row(
  municipalityId: string,
  provinceId: string,
  start: string,
  end: string,
  score: number,
): TrendScoreRow {
  return {
    municipalityId,
    provinceId,
    periodId: `${municipalityId}:${start}`,
    periodLabel: `${start} to ${end}`,
    periodStart: start,
    periodEnd: end,
    score,
  };
}

describe('monthSpan', () => {
  it('files an end on the 1st under the month before', () => {
    expect(monthSpan('2026-08-01', '2026-09-01')).toBe('2026-08..2026-08');
    expect(monthSpan('2026-08-01', '2026-08-31')).toBe('2026-08..2026-08');
  });

  it('crosses a year boundary backwards from a 1 January end', () => {
    expect(monthSpan('2025-12-01', '2026-01-01')).toBe('2025-12..2025-12');
  });

  it('keeps a period that starts and ends on the same 1st in its own month', () => {
    expect(monthSpan('2026-08-01', '2026-08-01')).toBe('2026-08..2026-08');
  });

  it('covers a financial year', () => {
    expect(monthSpan('2024-07-01', '2025-06-30')).toBe('2024-07..2025-06');
  });
});

describe('composeTrend', () => {
  it('is empty when the municipality has nothing to draw', () => {
    const register = [row('b', WC, '2024-07-01', '2025-06-30', 6)];
    expect(composeTrend([], register, WC)).toEqual([]);
  });

  it('averages the province and the country from every municipality scored in the period', () => {
    const own = [row('a', WC, '2024-07-01', '2025-06-30', 8)];
    const register = [
      ...own,
      row('b', WC, '2024-07-01', '2025-06-30', 6),
      row('c', EC, '2024-07-01', '2025-06-30', 4),
    ];

    expect(composeTrend(own, register, WC)).toEqual([
      expect.objectContaining({ municipality: 8, province: 7, national: 6 }),
    ]);
  });

  it('meets two municipalities who filed the same month under different dates', () => {
    const own = [row('a', WC, '2026-08-01', '2026-09-01', 8)];
    const register = [...own, row('b', WC, '2026-08-01', '2026-08-31', 4)];

    const points = composeTrend(own, register, WC);

    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ municipality: 8, province: 6, national: 6 });
  });

  it('counts a municipality once per span, keeping its later period', () => {
    const own = [row('a', WC, '2026-08-01', '2026-08-31', 8)];
    const register = [
      ...own,
      row('b', WC, '2026-08-01', '2026-08-15', 2),
      row('b', WC, '2026-08-16', '2026-08-31', 4),
    ];

    expect(composeTrend(own, register, WC)[0]).toMatchObject({
      province: 6,
      national: 6,
    });
  });

  it('leaves the provincial average null when nobody in the province was scored', () => {
    const own = [row('a', WC, '2024-07-01', '2025-06-30', 8)];
    const register = [...own, row('c', EC, '2024-07-01', '2025-06-30', 4)];

    // The municipality itself is in its province, so the provincial average is
    // never null for one of its own points. Asked about another province, it is.
    expect(composeTrend(own, register, 'province-nc')[0]).toMatchObject({
      province: null,
      national: 6,
    });
  });

  it('draws the averages through a month the municipality skipped', () => {
    const own = [
      row('a', WC, '2026-06-01', '2026-06-30', 7),
      row('a', WC, '2026-08-01', '2026-08-31', 9),
    ];
    const register = [
      ...own,
      row('b', WC, '2026-06-01', '2026-06-30', 5),
      row('b', WC, '2026-07-01', '2026-07-31', 5),
      row('b', WC, '2026-08-01', '2026-08-31', 5),
    ];

    const points = composeTrend(own, register, WC);

    expect(points.map((point) => [point.periodStart, point.municipality])).toEqual([
      ['2026-06-01', 7],
      ['2026-07-01', null],
      ['2026-08-01', 9],
    ]);
    expect(points[1]).toMatchObject({ province: 5, national: 5 });
  });

  it('ignores months before or after the history of the municipality itself', () => {
    const own = [row('a', WC, '2026-08-01', '2026-08-31', 8)];
    const register = [
      ...own,
      row('b', WC, '2026-07-01', '2026-07-31', 1),
      row('b', WC, '2026-09-01', '2026-09-30', 1),
    ];

    expect(composeTrend(own, register, WC)).toHaveLength(1);
  });

  it('does not plot a span that overlaps one the municipality has', () => {
    const own = [row('a', WC, '2026-08-01', '2026-09-30', 8)];
    const register = [...own, row('b', WC, '2026-08-01', '2026-08-31', 4)];

    const points = composeTrend(own, register, WC);

    expect(points).toHaveLength(1);
    // Different months, so it does not join the municipality's own average.
    expect(points[0]).toMatchObject({ province: 8, national: 8 });
  });
});
