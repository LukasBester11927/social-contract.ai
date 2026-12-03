import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTER,
  EXPLORE_PAGE_SIZE,
  exploreFilterFrom,
  exploreListUrl,
  explorePageFrom,
  exploreQueryParams,
  isExploreFiltered,
  municipalityCodesUrl,
} from './explore-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

describe('exploreQueryParams', () => {
  it('sends nothing when no filter is set', () => {
    expect(exploreQueryParams(EMPTY_FILTER)).toEqual({});
  });

  it('drops a whitespace-only search', () => {
    expect(exploreQueryParams({ ...EMPTY_FILTER, search: '   ' })).toEqual({});
  });

  it('trims the search term', () => {
    expect(exploreQueryParams({ ...EMPTY_FILTER, search: '  kouga ' })).toEqual({
      search: 'kouga',
    });
  });

  it('omits the "all" type segment', () => {
    expect(exploreQueryParams({ ...EMPTY_FILTER, type: 'all' })).toEqual({});
    expect(exploreQueryParams({ ...EMPTY_FILTER, type: 'metro' })).toEqual({
      type: 'metro',
    });
  });

  it('leaves page one out', () => {
    expect(exploreQueryParams(EMPTY_FILTER, 1)).toEqual({});
    expect(exploreQueryParams(EMPTY_FILTER, 3)).toEqual({ page: '3' });
  });

  it('carries every filter at once', () => {
    expect(
      exploreQueryParams(
        {
          search: 'cape',
          type: 'metro',
          province: 'WC',
          sort: 'name_desc',
        },
        2,
      ),
    ).toEqual({
      search: 'cape',
      type: 'metro',
      province: 'WC',
      sort: 'name_desc',
      page: '2',
    });
  });
});

describe('exploreFilterFrom', () => {
  it('reads an empty query as no filter', () => {
    expect(exploreFilterFrom(params({}))).toEqual(EMPTY_FILTER);
  });

  it('falls back to "all" for a type it does not offer', () => {
    expect(exploreFilterFrom(params({ type: 'village' })).type).toBe('all');
    expect(exploreFilterFrom(params({ type: 'district' })).type).toBe('district');
  });

  it('ignores a year left in an old link', () => {
    expect(exploreFilterFrom(params({ year: '2024/25' }))).toEqual(EMPTY_FILTER);
  });

  /** Explore no longer filters or orders by score, whatever an old link says. */
  it('ignores a band or a score sort left in an old link', () => {
    expect(exploreFilterFrom(params({ band: 'strong' }))).toEqual(EMPTY_FILTER);
    expect(exploreFilterFrom(params({ sort: 'score_desc' }))).toEqual(EMPTY_FILTER);
    expect(exploreFilterFrom(params({ sort: 'score_asc' }))).toEqual(EMPTY_FILTER);
  });

  it('round-trips a filter through the query parameters', () => {
    const filter = {
      search: 'cape',
      type: 'metro',
      province: 'WC',
      sort: 'name_desc',
    } as const;

    expect(exploreFilterFrom(params(exploreQueryParams(filter)))).toEqual(filter);
  });
});

describe('explorePageFrom', () => {
  it('defaults to the first page', () => {
    expect(explorePageFrom(params({}))).toBe(1);
  });

  it('refuses a page the endpoint would reject', () => {
    expect(explorePageFrom(params({ page: '0' }))).toBe(1);
    expect(explorePageFrom(params({ page: '-4' }))).toBe(1);
    expect(explorePageFrom(params({ page: 'banana' }))).toBe(1);
    expect(explorePageFrom(params({ page: '2.5' }))).toBe(1);
  });

  it('keeps a real page', () => {
    expect(explorePageFrom(params({ page: '7' }))).toBe(7);
  });
});

describe('isExploreFiltered', () => {
  it('is false for an untouched card', () => {
    expect(isExploreFiltered(EMPTY_FILTER)).toBe(false);
    expect(isExploreFiltered({ ...EMPTY_FILTER, search: '  ' })).toBe(false);
  });

  it.each([
    ['search', { search: 'kouga' }],
    ['type', { type: 'metro' as const }],
    ['province', { province: 'WC' }],
    ['sort', { sort: 'name_desc' as const }],
  ])('is true once %s is set', (_name, change) => {
    expect(isExploreFiltered({ ...EMPTY_FILTER, ...change })).toBe(true);
  });
});

describe('exploreListUrl', () => {
  it('always asks for a page of a known size', () => {
    expect(exploreListUrl(EMPTY_FILTER, 1)).toBe(
      `/municipalities?page=1&pageSize=${EXPLORE_PAGE_SIZE}`,
    );
  });

  it('holds back a search the endpoint would reject', () => {
    expect(exploreListUrl({ ...EMPTY_FILTER, search: 'c' }, 1)).not.toContain('search');
    expect(exploreListUrl({ ...EMPTY_FILTER, search: 'ca' }, 1)).toContain('search=ca');
  });

  it('leaves the sort to the API when the visitor did not choose one', () => {
    expect(exploreListUrl(EMPTY_FILTER, 1)).not.toContain('sort');
    expect(exploreListUrl({ ...EMPTY_FILTER, sort: 'name_desc' }, 1)).toContain(
      'sort=name_desc',
    );
  });

  it('never names a period, so the API serves the latest', () => {
    expect(exploreListUrl(EMPTY_FILTER, 1)).not.toContain('year');
  });
});

describe('municipalityCodesUrl', () => {
  it('asks for exactly the codes it was given', () => {
    expect(municipalityCodesUrl(['CPT', 'BUF'])).toBe(
      '/municipalities?codes=CPT%2CBUF&pageSize=2',
    );
  });
});
