import { toNumber } from '../db/numeric';
import { assessmentFor, metricScoreFrom, type ScoringRule } from './sci-formulas';

/** The columns of a `metric_value` row that decide its score. */
export interface ScorableReading {
  score: string | null;
  scoringRule: ScoringRule | null;
  rawValue: string | null;
  rawValueText: string | null;
  assessment?: string | null;
}

/**
 * A reading's score, derived from its raw value wherever there is a rule to
 * derive it with.
 *
 * An SCI workbook reading carries the row's `Score /10` formula as a rule, and
 * its score is worked out here on every request, so correcting a raw value
 * corrects the score, the pillar above it and the headline in one move. The
 * stored `score` is the fallback for readings that have no rule: the flat
 * format and the seed both state a score and nothing to derive it from.
 *
 * Every read path that shows one municipality's metric score goes through
 * this. Two paths deriving it two ways is how the metric page and the pillar
 * breakdown come to show different numbers for the same row.
 *
 * @returns 0 to 10, or null when the reading has not been scored: a gap, or a
 *   raw value the rule leaves unscored.
 */
export function readingScore(reading: ScorableReading): number | null {
  if (reading.scoringRule === null) {
    return toNumber(reading.score);
  }

  return metricScoreFrom(
    reading.scoringRule,
    toNumber(reading.rawValue),
    reading.rawValueText,
  );
}

/**
 * The word for a reading's score.
 *
 * Derived along with the score when the reading has a rule, since the stored
 * word describes the stored score and that is no longer the one on screen.
 * Otherwise the stored word first, which is the one the file was scored under,
 * and the ladder only for a flat-format reading that never had one.
 */
export function readingAssessment(
  reading: ScorableReading,
  score: number | null,
): string | null {
  return reading.scoringRule === null
    ? (reading.assessment ?? assessmentFor(score))
    : assessmentFor(score);
}
