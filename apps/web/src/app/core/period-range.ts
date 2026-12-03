const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** `2025-06` from `2025-06-01`, as numbers. */
function yearMonth(iso: string): { year: number; month: number } {
  const [year, month] = iso.split('-').map(Number);
  return { year, month };
}

/**
 * A period's dates to the month, short enough for a chart axis:
 * `Jun 2025`, `Jun - Jul 2025`, `Jul 2024 - Jun 2025`.
 *
 * A period's own label is its two full dates, which is the right name in a
 * table and far too long under a tick. Days are dropped because no upload
 * starts mid-month on purpose, and a period that does still reads as the
 * months it touches. An end on the 1st belongs to the month before, see
 * {@link endMonth}, so 1 September to 1 October reads `Sep 2026`: the month
 * the window picker files it under, rather than a pill saying `Sep - Oct`
 * beside a picker saying September.
 *
 * Read off the string rather than through `Date`, which parses a bare
 * `YYYY-MM-DD` as UTC midnight and, west of Greenwich, puts 1 June in May.
 *
 * @param start Inclusive `YYYY-MM-DD`.
 * @param end Inclusive `YYYY-MM-DD`.
 */
export function monthRange(start: string, end: string): string {
  const from = yearMonth(start);
  const to = yearMonth(`${endMonth(end)}-01`);
  const name = (month: number) => MONTHS[month - 1];

  if (from.year === to.year && from.month === to.month) {
    return `${name(from.month)} ${from.year}`;
  }

  if (from.year === to.year) {
    return `${name(from.month)} - ${name(to.month)} ${to.year}`;
  }

  return `${name(from.month)} ${from.year} - ${name(to.month)} ${to.year}`;
}

/** The dashboard's window: two calendar months, `YYYY-MM`, both included. */
export interface MonthRange {
  from: string;
  to: string;
}

/**
 * The month a period's end belongs to, for the range picker.
 *
 * A period entered as 1 September to 1 October is September, by the same
 * boundary-day rule the API applies, so an end on the 1st counts as the
 * month before. Without this the calendar would offer October for data that
 * stops on its first day.
 */
export function endMonth(end: string): string {
  const [year, month, day] = end.split('-').map(Number);

  if (day !== 1) {
    return end.slice(0, 7);
  }

  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, '0')}`;
}
