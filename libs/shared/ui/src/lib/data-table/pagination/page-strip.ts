/** A page number to offer, or the gap between two runs of them. */
export type PageSlot = number | 'gap';

/**
 * The page numbers a pager shows, with gaps where it skips some.
 *
 * Three at each end plus a neighbour either side of the current page, which is
 * what the design draws: page 1 of 10 reads `1 2 3 ... 8 9 10`. Keeping both
 * ends visible matters more than centring the window, because the far end is
 * somewhere people actually want to go: the oldest report in a library sorted
 * newest first, the end of an alphabetical list.
 *
 * A gap can hide a single page, so page 5 of 10 reads `1 2 3 4 5 6 ... 8 9 10`
 * with only page 7 behind the ellipsis. Substituting the number whenever the
 * gap is one wide reads better in that one case and makes the strip's width
 * unpredictable in every other, so it is left alone.
 *
 * @param current The page being shown, 1 based.
 * @param total Pages available. Always at least 1, per the API's `meta`.
 * @returns Ascending, with no two gaps adjacent. A single page gives `[1]`.
 */
export function pageStrip(current: number, total: number): PageSlot[] {
  const wanted = new Set<number>();

  for (const page of [1, 2, 3, total - 2, total - 1, total]) {
    if (page >= 1 && page <= total) wanted.add(page);
  }

  for (const page of [current - 1, current, current + 1]) {
    if (page >= 1 && page <= total) wanted.add(page);
  }

  const pages = [...wanted].sort((a, b) => a - b);
  const slots: PageSlot[] = [];

  for (const [index, page] of pages.entries()) {
    if (index > 0 && page - pages[index - 1] > 1) slots.push('gap');
    slots.push(page);
  }

  return slots;
}
