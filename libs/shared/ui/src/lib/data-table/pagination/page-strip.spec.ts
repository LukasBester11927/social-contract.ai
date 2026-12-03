import { describe, expect, it } from 'vitest';
import { pageStrip } from './page-strip';

describe('pageStrip', () => {
  it('shows every page when they all fit', () => {
    expect(pageStrip(1, 1)).toEqual([1]);
    expect(pageStrip(2, 3)).toEqual([1, 2, 3]);
    expect(pageStrip(3, 6)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  // The shape the design draws.
  it('keeps three at each end on the first page of ten', () => {
    expect(pageStrip(1, 10)).toEqual([1, 2, 3, 'gap', 8, 9, 10]);
  });

  it('carries the current page and its neighbours', () => {
    expect(pageStrip(6, 12)).toEqual([1, 2, 3, 'gap', 5, 6, 7, 'gap', 10, 11, 12]);
  });

  it('never puts two gaps together', () => {
    for (let total = 1; total <= 30; total++) {
      for (let current = 1; current <= total; current++) {
        const slots = pageStrip(current, total);
        const doubled = slots.some(
          (slot, i) => slot === 'gap' && slots[i - 1] === 'gap',
        );
        expect(doubled, `page ${current} of ${total}`).toBe(false);
      }
    }
  });

  it('is ascending and free of duplicates', () => {
    const numbers = pageStrip(5, 20).filter((slot): slot is number => slot !== 'gap');
    expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b));
  });
});
