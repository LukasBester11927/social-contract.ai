import { describe, expect, it } from 'vitest';
import {
  ADMIN_PUBLICATIONS_PAGE_SIZE,
  adminPublicationFilterFrom,
  adminPublicationListUrl,
  adminPublicationQueryParams,
  EMPTY_ADMIN_PUBLICATION_FILTER,
} from './admin-publication-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

describe('adminPublicationFilterFrom', () => {
  it('reads an empty parameter map as the empty filter', () => {
    expect(adminPublicationFilterFrom(params({}))).toEqual(
      EMPTY_ADMIN_PUBLICATION_FILTER,
    );
  });

  it('reads every filter back out', () => {
    expect(
      adminPublicationFilterFrom(
        params({
          search: 'audit',
          status: 'draft',
          type: 'brief',
          category: 'procurement',
          page: '4',
        }),
      ),
    ).toEqual({
      search: 'audit',
      status: 'draft',
      type: 'brief',
      category: 'procurement',
      page: 4,
    });
  });

  it('trims the search', () => {
    expect(adminPublicationFilterFrom(params({ search: '  audit  ' })).search).toBe(
      'audit',
    );
  });

  it.each(['0', '-3', 'banana', '1.5'])('falls back to page 1 for %s', (page) => {
    expect(adminPublicationFilterFrom(params({ page })).page).toBe(1);
  });
});

describe('adminPublicationQueryParams', () => {
  it('leaves out everything unset, so a cleared filter gives a bare path', () => {
    expect(adminPublicationQueryParams(EMPTY_ADMIN_PUBLICATION_FILTER)).toEqual({});
  });

  it('leaves page one out, so the first page has one URL and not two', () => {
    const query = adminPublicationQueryParams({
      ...EMPTY_ADMIN_PUBLICATION_FILTER,
      page: 1,
    });
    expect(query['page']).toBeUndefined();
  });

  it('carries the parts that were chosen', () => {
    expect(
      adminPublicationQueryParams({
        search: 'audit',
        status: 'archived',
        type: 'dataset',
        category: 'ict',
        page: 3,
      }),
    ).toEqual({
      search: 'audit',
      status: 'archived',
      type: 'dataset',
      category: 'ict',
      page: '3',
    });
  });
});

describe('adminPublicationListUrl', () => {
  it('always asks for a page and a page size', () => {
    const url = new URL(
      adminPublicationListUrl(EMPTY_ADMIN_PUBLICATION_FILTER),
      'http://x',
    );
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('pageSize')).toBe(String(ADMIN_PUBLICATIONS_PAGE_SIZE));
  });

  // No status means every status. The drafts are the whole reason this list
  // exists alongside the public one, so a default that hid them would make the
  // screen useless for the job it is for.
  it('sends no status filter by default, so drafts are included', () => {
    const url = new URL(
      adminPublicationListUrl(EMPTY_ADMIN_PUBLICATION_FILTER),
      'http://x',
    );
    expect(url.searchParams.has('status')).toBe(false);
  });

  // The endpoint's schema sets `min(2)` and answers 422 below it, which is a
  // strange thing to show somebody who has typed one letter and is still going.
  it('drops a one character search rather than sending a 422', () => {
    const url = new URL(
      adminPublicationListUrl({ ...EMPTY_ADMIN_PUBLICATION_FILTER, search: 'a' }),
      'http://x',
    );
    expect(url.searchParams.has('search')).toBe(false);
  });

  it('sends a search of two characters or more', () => {
    const url = new URL(
      adminPublicationListUrl({ ...EMPTY_ADMIN_PUBLICATION_FILTER, search: 'au' }),
      'http://x',
    );
    expect(url.searchParams.get('search')).toBe('au');
  });

  it('sends the status, type and category filters when they are set', () => {
    const url = new URL(
      adminPublicationListUrl({
        ...EMPTY_ADMIN_PUBLICATION_FILTER,
        status: 'published',
        type: 'report',
        category: 'audit_outcomes',
      }),
      'http://x',
    );
    expect(url.searchParams.get('status')).toBe('published');
    expect(url.searchParams.get('type')).toBe('report');
    expect(url.searchParams.get('category')).toBe('audit_outcomes');
  });
});
