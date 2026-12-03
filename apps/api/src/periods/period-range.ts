/**
 * What a period is called: its own two dates, `2024-07-01 to 2025-06-30`.
 *
 * The one place a label is built. Every period used to carry a type and a
 * name to go with it (`2024/25`), and a range that fitted no type got its
 * dates instead, so two periods side by side on one screen were named two
 * different ways. Now there is only the one way, and migration 0019 rewrote
 * the old names into it.
 *
 * @param start Inclusive `YYYY-MM-DD`.
 * @param end Inclusive `YYYY-MM-DD`.
 */
export function periodLabel(start: string, end: string): string {
  return `${start} to ${end}`;
}

/** Days from the first to the last day, both counted. */
function spanDays(start: string, end: string): number {
  const day = 24 * 60 * 60 * 1000;
  return Math.round((Date.parse(end) - Date.parse(start)) / day) + 1;
}

/**
 * Whether a period covers a year or more, which is what decides whether the
 * score chart reads it as a year or as part of one.
 *
 * Nearly a year counts. A financial year is 365 days, a leap one 366, and a
 * year reported as 1 July to 29 June is still that year to whoever uploaded
 * it; a quarter or a month is nowhere near the threshold, so the slack costs
 * nothing.
 */
export function isYearLong(start: string, end: string): boolean {
  return spanDays(start, end) >= 360;
}

/** The days a dashboard window covers: the 1st of one month to the last of another. */
export interface MonthWindow {
  /** `YYYY-MM-DD`, the 1st of the first month. */
  start: string;
  /** `YYYY-MM-DD`, the last day of the last month. */
  end: string;
}

/**
 * The window a `from` and `to` month name.
 *
 * @param from `YYYY-MM`.
 * @param to `YYYY-MM`, not before `from`.
 */
export function monthWindow(from: string, to: string): MonthWindow {
  const [year, month] = to.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return { start: `${from}-01`, end: `${to}-${String(lastDay).padStart(2, '0')}` };
}

/** `YYYY-MM-DD` one day later, without a time zone getting a say. */
function nextDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/**
 * Whether a period falls inside a dashboard window.
 *
 * Inside means the whole period, not some of it: a financial year is not
 * shown for a window of the three months at its end, because the score is
 * the year's and not those months'. The end may run one day past the
 * window, which is the boundary-day rule `supersedeOverlapping` uses: people
 * enter September as 1 September to 1 October, and that is September.
 */
export function withinWindow(
  period: { start: string; end: string },
  window: MonthWindow,
): boolean {
  return period.start >= window.start && period.end <= nextDay(window.end);
}
