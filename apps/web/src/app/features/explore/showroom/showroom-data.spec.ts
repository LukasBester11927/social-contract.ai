import type { ProvinceStats } from '@social-contracts/shared/api-types';
import { describe, expect, it } from 'vitest';
import { bandCountUrl, nationalAverage, shares, showcaseUrl } from './showroom-data';

function province(
  averageMunicipalScore: number | null,
  scoredMunicipalityCount: number,
): ProvinceStats {
  return {
    id: 'p',
    code: 'P',
    abbreviation: 'P',
    name: 'Province',
    slug: 'province',
    municipalityCount: scoredMunicipalityCount,
    scoredMunicipalityCount,
    score: null,
    band: null,
    rank: null,
    averageMunicipalScore,
    topMunicipality: null,
  };
}

describe('showcaseUrl', () => {
  it('asks for the first page in name order', () => {
    expect(showcaseUrl()).toBe('/municipalities?sort=name_asc&page=1&pageSize=24');
  });
});

describe('bandCountUrl', () => {
  it('asks for a single row of one band', () => {
    expect(bandCountUrl('strong')).toBe(
      '/municipalities?band=strong&page=1&pageSize=1',
    );
  });
});

describe('nationalAverage', () => {
  it('weights each province by how many of its municipalities are scored', () => {
    expect(nationalAverage([province(8, 3), province(4, 1)])).toBe(7);
  });

  it('skips a province with no scored municipality', () => {
    expect(nationalAverage([province(null, 0), province(6, 2)])).toBe(6);
  });

  it('is null before anything is scored', () => {
    expect(nationalAverage([province(null, 0)])).toBeNull();
    expect(nationalAverage([])).toBeNull();
  });
});

describe('shares', () => {
  it('turns counts into percentages of their sum', () => {
    expect(shares([1, 3])).toEqual([25, 75]);
  });

  it('is all zeros when there is nothing to share', () => {
    expect(shares([0, 0])).toEqual([0, 0]);
  });
});
