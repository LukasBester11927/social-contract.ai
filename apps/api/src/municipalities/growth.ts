import type { GrowthBasis } from '@social-contracts/shared/api-types';
import { isYearLong } from '../periods/period-range';

/** A period with the stored headline the municipality has for it. */
export interface ScoredPeriod {
  id: string;
  label: string;
  /** `YYYY-MM-DD`, both inclusive. */
  start: string;
  end: string;
  score: number | null;
}

/**
 * How far either side of "a year earlier" a period's end may fall and still
 * count as last year's. A financial year entered as ending on 30 June one
 * year and 1 July the next is the same year to whoever typed it, and the
 * nearest wrong candidate, a month either side, is further off than this.
 */
const YEAR_AGO_SLACK_DAYS = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` as a UTC timestamp, read off the string so no time zone moves it. */
function utc(iso: string, yearsBack = 0): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year - yearsBack, month - 1, day);
}

/**
 * Calendar months from one date to another, both counted.
 *
 * An end on the 1st belongs to the month before, the boundary-day rule
 * `withinWindow` applies: September entered as 1 September to 1 October is
 * one month, not two.
 */
export function spanMonths(start: string, end: string): number {
  const [startYear, startMonth] = start.split('-').map(Number);
  const [endYear, endMonth, endDay] = end.split('-').map(Number);
  const last = endYear * 12 + endMonth - (endDay === 1 ? 1 : 0);

  return last - (startYear * 12 + startMonth) + 1;
}

/**
 * Which growth the dashboard asks for over a span of dates: under twelve
 * months is the change since the previous period, twelve or more is the
 * change since a year ago.
 */
export function growthBasisFor(span: { start: string; end: string }): GrowthBasis {
  return spanMonths(span.start, span.end) >= 12 ? 'annual' : 'monthly';
}

/**
 * The period the focus period's score is compared with, for a basis.
 *
 * `monthly` is the newest shorter-than-a-year period that ends by the day
 * the focus starts, the shared boundary day allowed. A focus that is itself a
 * year has no previous month, so the answer is null rather than whichever
 * month happens to end before its first day.
 *
 * `annual` is the period of the focus's own kind (a year for a year, a month
 * for a month) whose end lies closest to a year before the focus's end,
 * within {@link YEAR_AGO_SLACK_DAYS}. Comparing a month with a whole year,
 * or the other way round, would measure the difference between two kinds of
 * report rather than any movement.
 *
 * @param scored Every period the municipality has a stored headline in, the
 *   focus included; unscored ones are skipped.
 * @returns Null when nothing qualifies.
 */
export function comparisonPeriod(
  basis: GrowthBasis,
  focus: { id: string; start: string; end: string },
  scored: readonly ScoredPeriod[],
): ScoredPeriod | null {
  const candidates = scored.filter(
    (period) => period.id !== focus.id && period.score !== null,
  );
  const focusIsYear = isYearLong(focus.start, focus.end);

  if (basis === 'monthly') {
    if (focusIsYear) return null;

    const boundary = utc(focus.start) + DAY_MS;
    return candidates
      .filter(
        (period) =>
          !isYearLong(period.start, period.end) && utc(period.end) <= boundary,
      )
      .reduce<ScoredPeriod | null>(
        (best, period) => (!best || period.end > best.end ? period : best),
        null,
      );
  }

  const target = utc(focus.end, 1);
  let best: ScoredPeriod | null = null;
  let bestDistance = Infinity;

  for (const period of candidates) {
    if (isYearLong(period.start, period.end) !== focusIsYear) continue;

    const distance = Math.abs(utc(period.end) - target) / DAY_MS;
    if (distance <= YEAR_AGO_SLACK_DAYS && distance < bestDistance) {
      best = period;
      bestDistance = distance;
    }
  }

  return best;
}
