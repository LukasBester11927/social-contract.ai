import type { PillarLookup, PillarScore } from '@social-contracts/shared/api-types';
import { describe, expect, it } from 'vitest';
import { pillarTeaserRows } from './pillar-teaser';

function lookup(
  code: string,
  name: string,
  description: string | null = null,
): PillarLookup {
  return { id: code, code, name, description, iconKey: null, colourToken: null };
}

function scored(code: string, name: string, score: number): PillarScore {
  return {
    pillar: { id: code, code, name, iconKey: null },
    score,
    assessment: null,
    source: 'stored',
    weightApplied: null,
    weightedScore: null,
    weightedContribution: null,
    dataCompleteness: null,
    band: { code: 'strong', name: 'Strong', colourToken: 'green-500' },
    judgement: null,
    keyUpdate: null,
    metrics: [],
  };
}

const CATALOGUE = [
  lookup('audit', 'Audit Outcomes'),
  lookup('finance', 'Financial Management'),
  lookup('water', 'Water Services'),
];

describe('pillarTeaserRows', () => {
  it('lists the scored pillars first, then locks the rest of the index', () => {
    const rows = pillarTeaserRows([scored('water', 'Water Services', 7.24)], CATALOGUE);

    expect(rows.map((row) => [row.code, row.score, row.locked])).toEqual([
      ['water', 72, false],
      ['audit', null, true],
      ['finance', null, true],
    ]);
    expect(rows[0].colour).toBe('var(--sc-band-green-500)');
  });

  it('locks every pillar when the response scored none', () => {
    expect(pillarTeaserRows(null, CATALOGUE).every((row) => row.locked)).toBe(true);
    expect(pillarTeaserRows([], CATALOGUE)).toHaveLength(3);
  });

  it('locks nothing when every pillar is scored', () => {
    const all = CATALOGUE.map((entry) => scored(entry.code, entry.name, 5));

    expect(pillarTeaserRows(all, CATALOGUE).some((row) => row.locked)).toBe(false);
  });

  it('shows the scored rows alone while the catalogue is loading', () => {
    expect(pillarTeaserRows([scored('audit', 'Audit Outcomes', 8)], [])).toHaveLength(
      1,
    );
  });

  it('gives scored and locked rows alike the register definition', () => {
    const rows = pillarTeaserRows(
      [scored('audit', 'Audit Outcomes', 8)],
      [
        lookup('audit', 'Audit Outcomes', 'How clean the books are.'),
        lookup('finance', 'Financial Management', 'Whether it can pay its bills.'),
      ],
    );

    expect(rows.map((row) => [row.code, row.description])).toEqual([
      ['audit', 'How clean the books are.'],
      ['finance', 'Whether it can pay its bills.'],
    ]);
  });

  it('has no definition for a scored row before the lookups load', () => {
    const [row] = pillarTeaserRows([scored('audit', 'Audit Outcomes', 8)], []);

    expect(row.description).toBeNull();
  });
});
