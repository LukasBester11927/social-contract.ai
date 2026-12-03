/**
 * The SCI workbook's own arithmetic, in TypeScript.
 *
 * Every number on the client's dashboard is a formula over the metric rows,
 * and this is that formula set. It runs when the stats response is built
 * rather than only at import, so a reading corrected in the database moves the
 * pillar score and the headline with it instead of leaving three numbers that
 * disagree until somebody re-uploads the file.
 *
 * Pure, and takes plain numbers. Nothing here reads a table, which is what
 * lets every expression be checked against the spreadsheet's own output in
 * `sci-formulas.spec.ts` without a database.
 *
 * The expressions are quoted from the workbook above each function. Where this
 * file and the sheet disagree, the sheet is right and this is the bug.
 */

/**
 * The eleven-step ladder the workbook labels a score with.
 *
 * Ordered high to low because that is how the sheet's nested IF reads, and
 * matching it line for line is the point.
 */
const ASSESSMENT_LADDER: [number, string][] = [
  [9.5, 'Excellent'],
  [8.5, 'Very Strong'],
  [7.5, 'Strong'],
  [6.5, 'Moderately Strong'],
  [5.5, 'Moderate'],
  [4.5, 'Moderately Weak'],
  [3.5, 'Weak'],
  [2.5, 'Very Weak'],
  [1.5, 'Poor'],
  [0.5, 'Very Poor'],
];

/** What a score below every threshold is called. */
const LOWEST_ASSESSMENT = 'Critical';

/** Scores and the /100 headline are both reported to two decimal places. */
const OUTPUT_SCALE = 2;

/** A comparison one step of a {@link ScoringRule} ladder makes against the raw value. */
export type LadderOperator = '>=' | '>' | '<=' | '<' | '=';

/**
 * How one metric's raw value becomes its `Score /10`.
 *
 * Every metric row in the workbook computes column E from column C with a
 * formula of its own, and the formulas come in three shapes. This is those
 * shapes as data, read out of the file at import by
 * `imports/score-formula.parser.ts` and stored on the reading, so the score
 * can be worked out whenever it is asked for rather than copied from whatever
 * Excel last cached.
 *
 * - `range` is `IF(OR(C<0,C>10),"",C)`: the raw value already is the score,
 *   and anything outside the range is left unscored.
 * - `ladder` is a nested `IF(C>=98,10,IF(C>=95,9,...,0))`: the first step
 *   whose comparison holds gives the score, and `otherwise` is the final
 *   else.
 * - `phrases` is the same nesting over text, `IF(C="Clean - sustained",10,...)`,
 *   for the metrics whose reading is an audit opinion rather than a quantity.
 */
export type ScoringRule =
  | { kind: 'range'; min: number; max: number }
  | {
      kind: 'ladder';
      steps: { op: LadderOperator; threshold: number; score: number }[];
      otherwise: number;
    }
  | {
      kind: 'phrases';
      phrases: { phrase: string; score: number }[];
      otherwise: number;
    };

/** Does this comparison hold? */
function holds(value: number, op: LadderOperator, threshold: number): boolean {
  switch (op) {
    case '>=':
      return value >= threshold;
    case '>':
      return value > threshold;
    case '<=':
      return value <= threshold;
    case '<':
      return value < threshold;
    case '=':
      return value === threshold;
  }
}

/**
 * Is this the phrase a `phrases` step names?
 *
 * Case-insensitive, because that is how Excel's `=` compares text: a raw
 * value typed as "clean - sustained" scores 10 on the sheet, and it has to
 * here too.
 */
export function phraseMatches(text: string, phrase: string): boolean {
  return text.toLowerCase() === phrase.toLowerCase();
}

/**
 * `Score /10` for one metric, worked out from its raw value.
 *
 * Follows the sheet everywhere but two places, both where Excel's coercion
 * would turn a missing reading into a confident score. A blank cell is 0 to
 * Excel, so `IF(C<=0,10,...)` scores an empty "repeat audit findings" row a
 * perfect 10. Text is greater than every number to Excel, so "N/A" in a
 * `>=` ladder clears the top step. Both are null here: nothing was measured,
 * and a pillar averages only what was.
 *
 * @param rawValue The numeric reading, or null when the reading is a phrase
 *   or there is none.
 * @param rawValueText The reading when it is a phrase.
 * @returns 0 to 10 as the rule gives it, unrounded. Null when the reading is
 *   missing, is the wrong kind for the rule, or falls outside a `range`. A
 *   phrase the rule does not list gets `otherwise`, exactly as the sheet's
 *   final else gives it; the importer refuses one before it is ever stored.
 */
export function metricScoreFrom(
  rule: ScoringRule,
  rawValue: number | null,
  rawValueText: string | null,
): number | null {
  if (rule.kind === 'phrases') {
    if (rawValueText === null) {
      return null;
    }

    return (
      rule.phrases.find((step) => phraseMatches(rawValueText, step.phrase))?.score ??
      rule.otherwise
    );
  }

  if (rawValue === null) {
    return null;
  }

  if (rule.kind === 'range') {
    return rawValue < rule.min || rawValue > rule.max ? null : rawValue;
  }

  return (
    rule.steps.find((step) => holds(rawValue, step.op, step.threshold))?.score ??
    rule.otherwise
  );
}

/** One metric row, reduced to the three cells every pillar formula reads. */
export interface ScoredMetric {
  /** Column E, `Score /10`. Null when the metric has not been scored. */
  score: number | null;
  /** Column H, `Metric Weight within Pillar`. Null when the file stated none. */
  weightWithinPillar: number | null;
  /** Column K. `reported` is the workbook's `AVAILABLE`. */
  dataStatus: string;
}

/** One pillar, reduced to what the summary sheet multiplies together. */
export interface WeightedPillar {
  /** `Pillar Score /10`, 0 to 10. */
  score: number | null;
  /** `Pillar Weight`, 0 to 1. */
  weight: number | null;
}

/**
 * Does this row count towards its pillar?
 *
 * The workbook tests `K="AVAILABLE"` and nothing else, so a row marked
 * unavailable drops out of both the numerator and the denominator: the pillar
 * is scored on what was assessed, and `dataCompleteness` is the only thing
 * that says how much that was. A row with no score is excluded too, which the
 * sheet gets for free because an empty cell multiplies to zero on both sides.
 */
function counts(metric: ScoredMetric): boolean {
  return (
    metric.dataStatus === 'reported' &&
    metric.score !== null &&
    metric.weightWithinPillar !== null
  );
}

/**
 * Round for the wire, at the scale the score columns hold.
 *
 * Only ever on the way out. Rounding a pillar score before it is multiplied by
 * its weight walks the headline off by a few hundredths, which is exactly the
 * sort of difference somebody notices next to the spreadsheet.
 */
export function toScoreScale(value: number): number {
  return Number(value.toFixed(OUTPUT_SCALE));
}

/**
 * The workbook's word for a score.
 *
 * Two cells compute this and they are the same ladder written twice: the
 * pillar row on the summary sheet nests `IF(C>=9.5,"Excellent",...)`, and each
 * metric row uses `CHOOSE(E+1,"Critical",...)`. The thresholds agree with
 * `CHOOSE` on every whole number from 0 to 10, and unlike `CHOOSE` they also
 * answer for the fractional pillar scores, so one function serves both.
 *
 * @returns Null for a metric that has not been scored, which is not the same
 *   as one scored zero: zero is `Critical`.
 */
export function assessmentFor(score: number | null): string | null {
  if (score === null) {
    return null;
  }

  return ASSESSMENT_LADDER.find(([floor]) => score >= floor)?.[1] ?? LOWEST_ASSESSMENT;
}

/**
 * `Pillar Score /10`, the weighted mean of the metrics that were assessed.
 *
 * The sheet writes it as
 * `IFERROR(SUMPRODUCT((K="AVAILABLE")*E*H)/SUMPRODUCT((K="AVAILABLE")*H),0)`.
 * Dividing by the available weight rather than by the total is what keeps a
 * pillar assessed on half its metrics on the same 0 to 10 scale as a complete
 * one, instead of halving it for the gap.
 *
 * Unrounded on purpose: the caller rounds once, after multiplying by the
 * pillar weight.
 *
 * @returns Null when nothing in the pillar counts. The sheet's `IFERROR` says
 *   0 there, but 0 on this scale means `Critical`, and "we assessed nothing"
 *   is not a judgement of failure. The caller decides what to show.
 */
export function pillarScoreFrom(metrics: ScoredMetric[]): number | null {
  let weightedTotal = 0;
  let weight = 0;

  for (const metric of metrics) {
    if (counts(metric)) {
      weightedTotal += (metric.score as number) * (metric.weightWithinPillar as number);
      weight += metric.weightWithinPillar as number;
    }
  }

  return weight === 0 ? null : weightedTotal / weight;
}

/**
 * `Data Completeness`, the share of a pillar's weight that had data behind it.
 *
 * `IFERROR(SUMPRODUCT((K="AVAILABLE")*H)/SUM(H),0)`. The denominator is every
 * metric's weight, assessed or not, which is what makes this the one number
 * that distinguishes a fully assessed pillar from a half assessed one whose
 * score looks just as solid.
 *
 * @returns 0 to 1, or null when no metric in the pillar states a weight at
 *   all, which is a pillar this arithmetic cannot say anything about.
 */
export function dataCompletenessFrom(metrics: ScoredMetric[]): number | null {
  let available = 0;
  let total = 0;

  for (const metric of metrics) {
    if (metric.weightWithinPillar === null) {
      continue;
    }

    total += metric.weightWithinPillar;

    if (counts(metric)) {
      available += metric.weightWithinPillar;
    }
  }

  return total === 0 ? null : available / total;
}

/**
 * `Weighted Contribution /100`, this pillar's share of the headline.
 *
 * `B5/10*B2*100`, which is the pillar score times its weight times ten. The
 * eight of them add up to the `SCI SCORE /100` the summary sheet prints.
 *
 * @returns Null when either half is missing, since a pillar with no weight
 *   contributes nothing knowable rather than nothing.
 */
export function weightedContributionFrom(pillar: WeightedPillar): number | null {
  return pillar.score === null || pillar.weight === null
    ? null
    : (pillar.score / 10) * pillar.weight * 100;
}

/**
 * `SCI SCORE /100`, as `SUM(D15:D22)` over the pillar contributions.
 *
 * Summed from unrounded contributions and rounded once here. Rounding each
 * pillar first and adding the results is a different number, and with eight
 * pillars it lands a few hundredths off what the spreadsheet prints.
 *
 * @returns The headline out of 100 and the same figure on the 0 to 10 scale
 *   `sci_score.overall_score` holds, or null when not one pillar could be
 *   weighted.
 */
export function overallScoreFrom(
  pillars: WeightedPillar[],
): { outOf100: number; outOf10: number } | null {
  const contributions = pillars
    .map(weightedContributionFrom)
    .filter((value): value is number => value !== null);

  if (contributions.length === 0) {
    return null;
  }

  const outOf100 = contributions.reduce((total, value) => total + value, 0);

  return {
    outOf100: toScoreScale(outOf100),
    // Not a second sum. The two scales are the same quantity, and deriving one
    // from the other is what stops them disagreeing in the last decimal.
    outOf10: toScoreScale(outOf100 / 10),
  };
}
