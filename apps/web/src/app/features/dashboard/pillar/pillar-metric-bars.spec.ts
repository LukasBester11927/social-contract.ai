import type { PillarMetric, ScoreBandLookup } from '@social-contracts/shared/api-types';
import { describe, expect, it } from 'vitest';
import { formatShare, pillarMetricBars } from './pillar-metric-bars';

const METRIC: PillarMetric = {
  code: 'audit_outcomes.audit-opinion',
  name: 'Audit opinion',
  shortName: null,
  unit: 'score',
  unitLabel: 'enum',
  decimalPlaces: 0,
  score: 8,
  rawValue: null,
  rawValueText: 'Unqualified - limited non-material findings',
  assessment: 'Strong',
  weightWithinPillar: 0.2,
  effectiveWeight: 0.024,
  dataStatus: 'AVAILABLE',
  isCogtaPriority: true,
  scoreNote: null,
  sourceReference: 'Auditor-General of South Africa MFMA 2024-25 Annexure 1',
  evidenceReference: 'FICT-2-10',
};

const BANDS: ScoreBandLookup[] = [
  {
    id: '1',
    code: 'strong',
    name: 'Strong',
    description: null,
    minScore: 7.5,
    maxScore: 8.49,
    colourToken: 'green-500',
  },
  {
    id: '2',
    code: 'functional',
    name: 'Functional',
    description: null,
    minScore: 6,
    maxScore: 7.49,
    colourToken: 'amber-500',
  },
];

describe('formatShare', () => {
  it('reads a share as a percentage to one decimal place at most', () => {
    expect(formatShare(0.2)).toBe('20%');
    expect(formatShare(0.024)).toBe('2.4%');
    expect(formatShare(1)).toBe('100%');
    expect(formatShare(null)).toBeNull();
  });
});

describe('pillarMetricBars', () => {
  const bar = (metric: PillarMetric, bands = BANDS) =>
    pillarMetricBars([metric], bands)[0];

  it('labels the bar with the metric and scores it out of 10', () => {
    expect(bar(METRIC)).toEqual({
      key: 'audit_outcomes.audit-opinion',
      label: 'Audit opinion',
      score: 8,
      display: '8',
      colour: 'var(--sc-band-green-500)',
    });
  });

  it('colours the bar by the band its score falls in', () => {
    expect(bar({ ...METRIC, score: 6 }).colour).toBe('var(--sc-band-amber-500)');
  });

  it('rounds the score to two places without padding it', () => {
    expect(bar({ ...METRIC, score: 6.6666 }).display).toBe('6.67');
  });

  it('draws the bar in the brand colour before the bands have loaded', () => {
    expect(bar(METRIC, [])).toMatchObject({ score: 8, colour: 'var(--sc-blue-600)' });
  });

  it('says Not stated for a metric that was not scored', () => {
    expect(bar({ ...METRIC, score: null })).toMatchObject({
      score: null,
      display: 'Not stated',
    });
  });
});
