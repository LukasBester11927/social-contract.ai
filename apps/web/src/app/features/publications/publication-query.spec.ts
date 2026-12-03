import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_PUBLICATIONS_PAGE_SIZE,
  EMPTY_PUBLICATION_FILTER,
  publicationFilterFrom,
  publicationListUrl,
  publicationQueryParams,
  PUBLICATIONS_PAGE_SIZE,
} from './publication-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>) {
  return { get: (name: string) => values[name] ?? null };
}

describe('publicationFilterFrom', () => {
  it('defaults to an unfiltered first page', () => {
    expect(publicationFilterFrom(params({}))).toEqual(EMPTY_PUBLICATION_FILTER);
  });

  it('reads a search, a category and a page', () => {
    expect(
      publicationFilterFrom(params({ search: 'audit', category: 'ict', page: '3' })),
    ).toEqual({ search: 'audit', category: 'ict', page: 3 });
  });

  it('trims the search term', () => {
    expect(publicationFilterFrom(params({ search: '  audit ' })).search).toBe('audit');
  });

  it.each(['0', '-3', 'banana', '1.5', ''])('falls back to page 1 for %o', (page) => {
    expect(publicationFilterFrom(params({ page })).page).toBe(1);
  });
});

describe('publicationQueryParams', () => {
  it('sends nothing when nothing is chosen', () => {
    expect(publicationQueryParams(EMPTY_PUBLICATION_FILTER)).toEqual({});
  });

  it('leaves page 1 out, so the first page has one URL', () => {
    const filter = { ...EMPTY_PUBLICATION_FILTER, category: 'ict' };
    expect(publicationQueryParams(filter)).toEqual({ category: 'ict' });
    expect(publicationQueryParams({ ...filter, page: 2 })).toEqual({
      category: 'ict',
      page: '2',
    });
  });

  it('drops a whitespace-only search', () => {
    expect(
      publicationQueryParams({ ...EMPTY_PUBLICATION_FILTER, search: '   ' }),
    ).toEqual({});
  });
});

describe('DASHBOARD_PUBLICATIONS_PAGE_SIZE', () => {
  // `.grid` in `dashboard-publications.scss` lays the cards out with
  // `auto-fill` and caps itself at four columns, so the column count is
  // whatever fits between one and four. A page size that does not divide all
  // four leaves the last row of a full page short: nine drew two rows of four
  // and stranded a single card on a third.
  it.each([1, 2, 3, 4])('fills whole rows at %i columns', (columns) => {
    expect(DASHBOARD_PUBLICATIONS_PAGE_SIZE % columns).toBe(0);
  });
});

describe('publicationListUrl', () => {
  it('always pins the page and the page size', () => {
    expect(publicationListUrl(EMPTY_PUBLICATION_FILTER)).toBe(
      `/publications?page=1&pageSize=${PUBLICATIONS_PAGE_SIZE}`,
    );
  });

  // The endpoint's schema sets min(2) on `search` and answers 422 below it.
  it('holds a one-character search back from the API', () => {
    expect(
      publicationListUrl({ ...EMPTY_PUBLICATION_FILTER, search: 'a' }),
    ).not.toContain('search');
    expect(publicationListUrl({ ...EMPTY_PUBLICATION_FILTER, search: 'au' })).toContain(
      'search=au',
    );
  });

  it('encodes a search that needs it', () => {
    expect(
      publicationListUrl({ ...EMPTY_PUBLICATION_FILTER, search: 'audit & spend' }),
    ).toContain('search=audit+%26+spend');
  });

  it("takes the calling screen's page size", () => {
    expect(
      publicationListUrl(EMPTY_PUBLICATION_FILTER, DASHBOARD_PUBLICATIONS_PAGE_SIZE),
    ).toBe(`/publications?page=1&pageSize=${DASHBOARD_PUBLICATIONS_PAGE_SIZE}`);
  });

  // It is the screen's business, not the visitor's, so it must not turn up in
  // the shareable half of the filter as well.
  it('keeps the page size out of the address bar', () => {
    expect(publicationQueryParams(EMPTY_PUBLICATION_FILTER)).not.toHaveProperty(
      'pageSize',
    );
  });
});
