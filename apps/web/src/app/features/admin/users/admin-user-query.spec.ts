import { describe, expect, it } from 'vitest';
import {
  ADMIN_USERS_PAGE_SIZE,
  adminUserFilterFrom,
  adminUserListUrl,
  adminUserQueryParams,
  EMPTY_ADMIN_USER_FILTER,
} from './admin-user-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

describe('adminUserFilterFrom', () => {
  it('reads an empty parameter map as the empty filter', () => {
    expect(adminUserFilterFrom(params({}))).toEqual(EMPTY_ADMIN_USER_FILTER);
  });

  it('reads every filter back out', () => {
    expect(
      adminUserFilterFrom(
        params({ search: 'nomsa', role: 'admin', status: 'disabled', page: '3' }),
      ),
    ).toEqual({ search: 'nomsa', role: 'admin', status: 'disabled', page: 3 });
  });

  it('trims the search', () => {
    expect(adminUserFilterFrom(params({ search: '  nomsa  ' })).search).toBe('nomsa');
  });

  it.each(['0', '-3', 'banana', '1.5'])('falls back to page 1 for %s', (page) => {
    expect(adminUserFilterFrom(params({ page })).page).toBe(1);
  });

  it('ignores a status outside the pair the endpoint knows', () => {
    expect(adminUserFilterFrom(params({ status: 'pending' })).status).toBeNull();
  });
});

describe('adminUserQueryParams', () => {
  it('leaves out everything unset, so a cleared filter gives a bare path', () => {
    expect(adminUserQueryParams(EMPTY_ADMIN_USER_FILTER)).toEqual({});
  });

  it('leaves page one out, so the first page has one URL and not two', () => {
    const params = adminUserQueryParams({ ...EMPTY_ADMIN_USER_FILTER, page: 1 });
    expect(params['page']).toBeUndefined();
  });

  it('carries the parts that were chosen', () => {
    expect(
      adminUserQueryParams({
        search: 'nomsa',
        role: 'admin',
        status: 'active',
        page: 2,
      }),
    ).toEqual({ search: 'nomsa', role: 'admin', status: 'active', page: '2' });
  });
});

describe('adminUserListUrl', () => {
  it('always asks for a page and a page size', () => {
    const url = new URL(adminUserListUrl(EMPTY_ADMIN_USER_FILTER), 'http://x');
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('pageSize')).toBe(String(ADMIN_USERS_PAGE_SIZE));
  });

  // The endpoint's schema sets `min(2)` and answers 422 below it, which is a
  // strange thing to show somebody who has typed one letter and is still going.
  it('drops a one character search rather than sending a 422', () => {
    const url = new URL(
      adminUserListUrl({ ...EMPTY_ADMIN_USER_FILTER, search: 'n' }),
      'http://x',
    );
    expect(url.searchParams.has('search')).toBe(false);
  });

  it('sends a search of two characters or more', () => {
    const url = new URL(
      adminUserListUrl({ ...EMPTY_ADMIN_USER_FILTER, search: 'no' }),
      'http://x',
    );
    expect(url.searchParams.get('search')).toBe('no');
  });

  it('sends the role and status filters when they are set', () => {
    const url = new URL(
      adminUserListUrl({
        ...EMPTY_ADMIN_USER_FILTER,
        role: 'admin',
        status: 'disabled',
      }),
      'http://x',
    );
    expect(url.searchParams.get('role')).toBe('admin');
    expect(url.searchParams.get('status')).toBe('disabled');
  });
});
