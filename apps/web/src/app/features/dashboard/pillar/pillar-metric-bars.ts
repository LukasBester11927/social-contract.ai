import type { PillarMetric, ScoreBandLookup } from '@social-contracts/shared/api-types';
import { bandColour, bandForScore } from '../../../core/score-scale';
import type { ScoreBar } from '../score-bars/score-bars';

/**
 * What every figure on a pillar tab says when the workbook did not give it.
 *
 * One phrase for the tiles, the bars and the prose alike, so an unknown reads
 * the same wherever it lands rather than as a dash in one place and an
 * apology in another. Not "0" or "N/A": a missing weight has not been
 * assessed as zero, and "not applicable" claims something nobody said.
 */
export const NOT_STATED = 'Not stated';

/**
 * A share such as a pillar's weight as a percentage: 0.2 is "20%", 0.024
 * is "2.4%".
 *
 * One decimal place and no trailing zero, because the effective weights are
 * small enough that a whole number rounds half of them to "2%".
 */
export function formatShare(share: number | null): string | null {
  return share === null ? null : `${Number((share * 100).toFixed(1))}%`;
}

/**
 * A pillar's metrics as bars, one per `PillarMetric`, scored out of 10 the way
 * the workbook prints them.
 *
 * Coloured by the index's own bands rather than the workbook's cell fills, so
 * a 7 is the same colour here as a pillar scoring 7 on the overview. While the
 * bands are still loading, or if `/lookups` failed, a bar takes the brand blue
 * that {@link bandColour} gives a band it does not know, rather than a grey
 * that reads as unscored.
 *
 * The raw value, the unit and the assessment are left out on purpose: the bar
 * and its score are the comparison this screen is for. The CoGTA flag, both
 * weights, the evidence reference and the data status are the workbook's
 * working columns. All of them are still on the wire for a screen that wants
 * them, and the sources and score notes are listed under the bars.
 *
 * @returns Empty when nothing has been imported for the pillar.
 */
export function pillarMetricBars(
  metrics: readonly PillarMetric[],
  bands: readonly ScoreBandLookup[],
): ScoreBar[] {
  return metrics.map((metric) => {
    const band = bandForScore(metric.score, bands);
    return {
      key: metric.code,
      label: metric.name,
      score: metric.score,
      display:
        metric.score === null ? NOT_STATED : String(Number(metric.score.toFixed(2))),
      colour: bandColour(band?.colourToken ?? ''),
    };
  });
}
