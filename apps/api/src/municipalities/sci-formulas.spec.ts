import { describe, expect, it } from 'vitest';
import {
  assessmentFor,
  dataCompletenessFrom,
  overallScoreFrom,
  pillarScoreFrom,
  toScoreScale,
  weightedContributionFrom,
  type ScoredMetric,
} from './sci-formulas';

/** One available reading, which is what most of these tests are made of. */
function metric(
  score: number | null,
  weightWithinPillar: number | null,
  dataStatus = 'reported',
): ScoredMetric {
  return { score, weightWithinPillar, dataStatus };
}

/**
 * The Audit Outcomes sheet of the client's September 2026 prototype.
 *
 * Eight real rows with their real weights. The sheet computes 7.35 from them,
 * which is what `pillarScoreFrom` has to reproduce.
 */
const AUDIT_OUTCOMES: ScoredMetric[] = [
  metric(8, 0.2), // Audit opinion
  metric(7, 0.1), // Five-year audit trend
  metric(8, 0.15), // Quality of Annual Financial Statements
  metric(7, 0.1), // Performance-reporting quality
  metric(6, 0.1), // Material compliance findings
  metric(8, 0.1), // Material irregularities
  metric(7, 0.1), // Repeat audit findings
  metric(7, 0.15), // Audit action-plan implementation
];

/**
 * The Livability & Equity sheet, whose weights are the repeating decimals the
 * workbook produces by dividing evenly. The sheet computes 3.611111111.
 */
const LIVABILITY: ScoredMetric[] = [
  metric(3, 0.16666667),
  metric(4, 0.16666667),
  metric(3, 0.11111111),
  metric(4, 0.22222222),
  metric(5, 0.11111111),
  metric(2, 0.11111111),
  metric(4, 0.11111111),
];

/** The eight pillars of that workbook, with the scores and weights it states. */
const ALL_PILLARS = [
  { score: 7.35, weight: 0.12 }, // Audit Outcomes
  { score: 6.68, weight: 0.12 }, // Procurement & SCM
  { score: 6.740740741, weight: 0.18 }, // Financial Management
  { score: 7.35, weight: 0.13 }, // Administrative Capacity
  { score: 7.670588235, weight: 0.1 }, // Transparency & Accountability
  { score: 7.4, weight: 0.15 }, // Service Delivery
  { score: 7.333333333, weight: 0.1 }, // Economic Competitiveness
  { score: 3.611111111, weight: 0.1 }, // Livability & Equity
];

describe('pillarScoreFrom', () => {
  it('reproduces the pillar score the Audit Outcomes sheet computes', () => {
    expect(toScoreScale(pillarScoreFrom(AUDIT_OUTCOMES) as number)).toBe(7.35);
  });

  it('reproduces it for weights that are repeating decimals', () => {
    expect(pillarScoreFrom(LIVABILITY) as number).toBeCloseTo(3.611111111, 6);
  });

  it('divides by the weight that was assessed, not by the whole pillar', () => {
    // Half the pillar is missing. The two that were assessed both scored 8, so
    // the pillar is an 8 on what is known, not a 4 for the gap.
    const half = [metric(8, 0.25), metric(8, 0.25), metric(null, 0.5, 'not_available')];

    expect(pillarScoreFrom(half)).toBe(8);
  });

  it('leaves out a row marked unavailable even when it carries a score', () => {
    const withStale = [...AUDIT_OUTCOMES, metric(0, 0.5, 'not_available')];

    expect(toScoreScale(pillarScoreFrom(withStale) as number)).toBe(7.35);
  });

  it('leaves out a row marked not applicable', () => {
    const withNa = [...AUDIT_OUTCOMES, metric(10, 1, 'not_applicable')];

    expect(toScoreScale(pillarScoreFrom(withNa) as number)).toBe(7.35);
  });

  it('leaves out a reported row that has never been scored', () => {
    expect(pillarScoreFrom([metric(8, 0.5), metric(null, 0.5)])).toBe(8);
  });

  it('leaves out a row with no weight, which it cannot place', () => {
    expect(pillarScoreFrom([metric(8, 0.5), metric(2, null)])).toBe(8);
  });

  it('says nothing rather than zero when the pillar has nothing to go on', () => {
    // The sheet's IFERROR gives 0 here, but 0 on this scale reads as
    // "Critical" and an unassessed pillar has not failed.
    expect(pillarScoreFrom([])).toBeNull();
    expect(pillarScoreFrom([metric(null, null)])).toBeNull();
    expect(pillarScoreFrom([metric(9, 0.5, 'not_available')])).toBeNull();
  });

  it('keeps a zero score, which is a judgement rather than a gap', () => {
    expect(pillarScoreFrom([metric(0, 0.5), metric(0, 0.5)])).toBe(0);
  });
});

describe('dataCompletenessFrom', () => {
  it('is 1 for a pillar with every metric assessed', () => {
    expect(dataCompletenessFrom(AUDIT_OUTCOMES)).toBe(1);
  });

  it('measures weight rather than counting rows', () => {
    // Two of three rows are assessed, but they carry only a quarter of the
    // weight between them.
    const uneven = [
      metric(8, 0.125),
      metric(8, 0.125),
      metric(null, 0.75, 'not_available'),
    ];

    expect(dataCompletenessFrom(uneven)).toBe(0.25);
  });

  it('counts the whole pillar in the denominator, gaps included', () => {
    expect(
      dataCompletenessFrom([metric(8, 0.5), metric(null, 0.5, 'not_available')]),
    ).toBe(0.5);
  });

  it('says nothing when no metric in the pillar states a weight', () => {
    expect(dataCompletenessFrom([])).toBeNull();
    expect(dataCompletenessFrom([metric(8, null)])).toBeNull();
  });
});

describe('weightedContributionFrom', () => {
  it('is the score over ten, times the weight, times a hundred', () => {
    // The Audit Outcomes row of the summary sheet: 7.35 at a weight of 0.12
    // contributes 8.82 of the 100.
    expect(weightedContributionFrom({ score: 7.35, weight: 0.12 })).toBeCloseTo(
      8.82,
      9,
    );
  });

  it('says nothing when either half is missing', () => {
    expect(weightedContributionFrom({ score: null, weight: 0.12 })).toBeNull();
    expect(weightedContributionFrom({ score: 7.35, weight: null })).toBeNull();
  });
});

describe('overallScoreFrom', () => {
  it('reproduces the headline the summary sheet prints', () => {
    // The sheet's SCI SCORE /100 cell reads 68.23936601.
    expect(overallScoreFrom(ALL_PILLARS)).toEqual({ outOf100: 68.24, outOf10: 6.82 });
  });

  it('sums unrounded contributions, not rounded ones', () => {
    // Four pillars contributing 12.5125 each. Rounding every contribution to
    // two decimals first gives 4 x 12.51 = 50.04; the spreadsheet adds the
    // full-precision figures and gets 50.05.
    const awkward = Array.from({ length: 4 }, () => ({ score: 5.005, weight: 0.25 }));

    expect(overallScoreFrom(awkward)?.outOf100).toBe(50.05);
  });

  it('derives the two scales from one sum so they cannot disagree', () => {
    const result = overallScoreFrom(ALL_PILLARS);

    expect(result?.outOf10).toBe(
      toScoreScale((result as { outOf100: number }).outOf100 / 10),
    );
  });

  it('skips a pillar it cannot weight rather than treating it as zero', () => {
    const partial = [
      { score: 8, weight: 0.5 },
      { score: 9, weight: null },
    ];

    // 8/10 * 0.5 * 100 = 40, and the unweighted pillar contributes nothing.
    expect(overallScoreFrom(partial)?.outOf100).toBe(40);
  });

  it('says nothing when not one pillar can be weighted', () => {
    expect(overallScoreFrom([])).toBeNull();
    expect(overallScoreFrom([{ score: 8, weight: null }])).toBeNull();
  });
});

describe('assessmentFor', () => {
  it.each([
    [10, 'Excellent'],
    [9, 'Very Strong'],
    [8, 'Strong'],
    [7, 'Moderately Strong'],
    [6, 'Moderate'],
    [5, 'Moderately Weak'],
    [4, 'Weak'],
    [3, 'Very Weak'],
    [2, 'Poor'],
    [1, 'Very Poor'],
    [0, 'Critical'],
  ])('agrees with the workbook CHOOSE ladder at %s', (score, label) => {
    expect(assessmentFor(score)).toBe(label);
  });

  it.each([
    [9.5, 'Excellent'],
    [9.49, 'Very Strong'],
    [7.5, 'Strong'],
    [7.49, 'Moderately Strong'],
    [0.5, 'Very Poor'],
    [0.49, 'Critical'],
  ])('lands on the threshold the nested IF uses at %s', (score, label) => {
    expect(assessmentFor(score)).toBe(label);
  });

  it('labels the pillar scores the prototype dashboard shows', () => {
    expect(assessmentFor(7.35)).toBe('Moderately Strong');
    expect(assessmentFor(7.670588235)).toBe('Strong');
    expect(assessmentFor(3.611111111)).toBe('Weak');
    expect(assessmentFor(6.82)).toBe('Moderately Strong');
  });

  it('says nothing for a metric that has not been scored', () => {
    expect(assessmentFor(null)).toBeNull();
  });
});
