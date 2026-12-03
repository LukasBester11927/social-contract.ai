import type { ScoreTrendPoint } from '@social-contracts/shared/api-types';
import { toScoreScale } from './sci-formulas';

/** One municipality's stored headline for one period. */
export interface TrendScoreRow {
  municipalityId: string;
  provinceId: string;
  periodId: string;
  periodLabel: string;
  /** `YYYY-MM-DD`, both inclusive. */
  periodStart: string;
  periodEnd: string;
  /** The stored `overall_score`, on the 0 to 10 scale. */
  score: number;
}

/**
 * The calendar months a period covers, as the key the chart compares on.
 *
 * Two municipalities rarely file the same month under the same dates: one
 * enters August as 1 August to 1 September, another as 1 August to 31
 * August, and `findOrCreatePeriod` files those as two periods. Averaging by
 * period id would leave each of them alone in its own average. Both are
 * `2026-08..2026-08` here, by the boundary-day rule `withinWindow` and the
 * web app's `monthRange` apply, so they meet in one average and the point
 * carries the label the chart was going to print anyway.
 *
 * @returns `YYYY-MM..YYYY-MM`. A period ending on the 1st it started on
 *   stays in its own month rather than ending before it began.
 */
export function monthSpan(start: string, end: string): string {
  const from = start.slice(0, 7);
  const [year, month, day] = end.split('-').map(Number);

  let to = end.slice(0, 7);
  if (day === 1) {
    to =
      month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
  }

  return `${from}..${to < from ? from : to}`;
}

/** Mean of the scores, on the scale the column holds, or null for none. */
function mean(scores: readonly number[]): number | null {
  if (scores.length === 0) {
    return null;
  }

  return toScoreScale(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

/**
 * The score chart's three lines: one municipality, and the provincial and
 * national averages of every municipality scored in the same months.
 *
 * The averages are worked out here, from the municipalities' own headlines,
 * rather than read off the provincial and national `sci_score` rows. Only the
 * seed ever wrote those, for its own financial years, so every uploaded
 * period, and every month, drew a municipality alone on a chart that promised
 * two averages beside it.
 *
 * Over the stored `overall_score`, the leaderboard's trade-off: deriving
 * every municipality's headline per request is not viable, and the two agree
 * as long as readings change by re-import.
 *
 * The chart runs from the municipality's first point to its last and no
 * further. A month inside that span that it has no score for still gets the
 * averages, so a gap in its history shows as a gap in its line rather than
 * the axis closing up over it; a month outside it is somebody else's history.
 *
 * Each municipality counts once per span of months. Two of its periods that
 * cover the same months (two halves of August, say) would otherwise weigh it
 * double in that month's averages; the later one is the one kept.
 *
 * @param own The municipality's own rows, already narrowed to what the chart
 *   draws (the granularity and the window).
 * @param register Every published municipality's rows, the municipality's own
 *   included, narrowed the same way. Rows outside the span of `own` are
 *   ignored, so the caller may over-fetch.
 * @param provinceId The municipality's province, which picks the rows the
 *   provincial average is taken over.
 * @returns One point per period of `own`, plus one per span of months inside
 *   its first and last that it has no score for, in order of start date.
 *   Empty when `own` is, since there is then no span to draw. `province` is
 *   null only for a span no municipality in the province was scored in, and
 *   `national` likewise.
 */
export function composeTrend(
  own: readonly TrendScoreRow[],
  register: readonly TrendScoreRow[],
  provinceId: string,
): ScoreTrendPoint[] {
  if (own.length === 0) {
    return [];
  }

  const spans = own.map((row) => monthSpan(row.periodStart, row.periodEnd));
  const first = spans.reduce((min, span) => (span < min ? span : min)).slice(0, 7);
  const last = spans
    .map((span) => span.slice(-7))
    .reduce((max, month) => (month > max ? month : max));

  // Span key, then municipality, so a municipality is one score per span.
  const bySpan = new Map<string, Map<string, TrendScoreRow>>();

  for (const row of register) {
    const span = monthSpan(row.periodStart, row.periodEnd);
    if (span.slice(0, 7) < first || span.slice(-7) > last) {
      continue;
    }

    let scores = bySpan.get(span);
    if (!scores) {
      scores = new Map();
      bySpan.set(span, scores);
    }

    const kept = scores.get(row.municipalityId);
    if (!kept || row.periodStart > kept.periodStart) {
      scores.set(row.municipalityId, row);
    }
  }

  const averagesFor = (span: string) => {
    const rows = [...(bySpan.get(span)?.values() ?? [])];
    return {
      province: mean(
        rows.filter((row) => row.provinceId === provinceId).map((row) => row.score),
      ),
      national: mean(rows.map((row) => row.score)),
    };
  };

  const points: ScoreTrendPoint[] = own.map((row, index) => ({
    periodId: row.periodId,
    periodLabel: row.periodLabel,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    municipality: row.score,
    ...averagesFor(spans[index]),
  }));

  // The spans the municipality has no score in. One that overlaps a span it
  // does have is left out: a lone "Aug 2026" beside its own "Aug - Sep 2026"
  // would plot the same month twice. The rest are named by the earliest
  // period filed under them, which reads the same on the axis as any other.
  const overlapsOwn = (span: string) =>
    spans.some(
      (mine) =>
        span.slice(0, 7) <= mine.slice(-7) && mine.slice(0, 7) <= span.slice(-7),
    );

  for (const [span, scores] of bySpan) {
    if (overlapsOwn(span)) {
      continue;
    }

    const named = [...scores.values()].reduce((earliest, row) =>
      row.periodStart < earliest.periodStart ? row : earliest,
    );

    points.push({
      periodId: named.periodId,
      periodLabel: named.periodLabel,
      periodStart: named.periodStart,
      periodEnd: named.periodEnd,
      municipality: null,
      ...averagesFor(span),
    });
  }

  return points.sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}
