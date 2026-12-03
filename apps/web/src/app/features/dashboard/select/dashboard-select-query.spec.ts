import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_SELECT_PAGE_SIZE,
  EMPTY_DASHBOARD_SELECT_FILTER,
  dashboardSelectFilterFrom,
  dashboardSelectListUrl,
  dashboardSelectQueryParams,
  isDashboardSelectFiltered,
  type DashboardSelectFilter,
} from './dashboard-select-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

function filter(change: Partial<DashboardSelectFilter>): DashboardSelectFilter {
  return { ...EMPTY_DASHBOARD_SELECT_FILTER, ...change };
}

function apiQuery(value: DashboardSelectFilter): URLSearchParams {
  return new URLSearchParams(dashboardSelectListUrl(value).split('?')[1]);
}

describe('dashboardSelectFilterFrom', () => {
  it('reads every field out of the URL', () => {
    expect(
      dashboardSelectFilterFrom(
        params({
          search: 'cape',
          type: 'metro',
          province: 'WC',
          band: 'strong',
          page: '3',
        }),
      ),
    ).toEqual({
      search: 'cape',
      type: 'metro',
      province: 'WC',
      page: 3,
    });
  });

  /** An old link may still carry one; the picker no longer filters by score. */
  it('ignores a band left in the URL', () => {
    expect(dashboardSelectFilterFrom(params({ band: 'strong' }))).toEqual(
      EMPTY_DASHBOARD_SELECT_FILTER,
    );
  });

  it('opens unfiltered on the first page when the URL names nothing', () => {
    expect(dashboardSelectFilterFrom(params({}))).toEqual(
      EMPTY_DASHBOARD_SELECT_FILTER,
    );
  });

  it('treats an empty filter value as unset', () => {
    expect(dashboardSelectFilterFrom(params({ province: '' })).province).toBeNull();
  });

  /**
   * A mangled link should land on the picker, not on an error screen: the
   * endpoint answers a page below one with a 422.
   */
  it.each(['0', '-2', 'banana', '1.5', ''])('falls back to page 1 on %o', (value) => {
    expect(dashboardSelectFilterFrom(params({ page: value })).page).toBe(1);
  });
});

describe('dashboardSelectQueryParams', () => {
  it('leaves the unfiltered first page bare, so the picker has one URL', () => {
    expect(dashboardSelectQueryParams(EMPTY_DASHBOARD_SELECT_FILTER)).toEqual({});
  });

  it('names any later page', () => {
    expect(dashboardSelectQueryParams(filter({ page: 4 }))).toEqual({ page: '4' });
  });

  it('carries only the filters that were set', () => {
    expect(
      dashboardSelectQueryParams(filter({ search: '  cape ', province: 'WC' })),
    ).toEqual({ search: 'cape', province: 'WC' });
  });

  it('drops a search of nothing but spaces', () => {
    expect(dashboardSelectQueryParams(filter({ search: '   ' }))).toEqual({});
  });

  it('round-trips through the URL', () => {
    const value = filter({ search: 'cape', type: 'metro', province: 'WC', page: 2 });

    expect(
      dashboardSelectFilterFrom(params(dashboardSelectQueryParams(value))),
    ).toEqual(value);
  });
});

describe('isDashboardSelectFiltered', () => {
  it('is false for the picker as everybody arrives at it', () => {
    expect(isDashboardSelectFiltered(EMPTY_DASHBOARD_SELECT_FILTER)).toBe(false);
  });

  it('is false on a later page of the unfiltered list', () => {
    expect(isDashboardSelectFiltered(filter({ page: 3 }))).toBe(false);
  });

  /** One letter is never sent, so the grid on screen is not narrowed by it. */
  it('ignores a search too short to be sent', () => {
    expect(isDashboardSelectFiltered(filter({ search: 'c' }))).toBe(false);
  });

  it.each([
    ['search', { search: 'ca' }],
    ['type', { type: 'metro' }],
    ['province', { province: 'WC' }],
  ])('is true once the %s is set', (_name, change) => {
    expect(isDashboardSelectFiltered(filter(change))).toBe(true);
  });
});

describe('dashboardSelectListUrl', () => {
  it('asks the dashboard list for one alphabetical page', () => {
    expect(dashboardSelectListUrl(filter({ page: 2 }))).toBe(
      `/profile/municipalities?sort=name_asc&page=2&pageSize=${DASHBOARD_SELECT_PAGE_SIZE}`,
    );
  });

  /**
   * The endpoint reads a missing `page`/`pageSize` pair as "the whole
   * register", which is what the sidenav's rail wants and what would quietly
   * undo the picker's paging.
   */
  it('always sends both halves of the paging pair', () => {
    const query = apiQuery(EMPTY_DASHBOARD_SELECT_FILTER);

    expect(query.get('page')).toBe('1');
    expect(query.get('pageSize')).toBe(String(DASHBOARD_SELECT_PAGE_SIZE));
  });

  it('sends every filter that was set', () => {
    const query = apiQuery(filter({ search: ' cape ', type: 'metro', province: 'WC' }));

    expect(query.get('search')).toBe('cape');
    expect(query.get('type')).toBe('metro');
    expect(query.get('province')).toBe('WC');
    expect(query.has('band')).toBe(false);
  });

  /** A lone letter is a 422 from the endpoint, so it stays in the box. */
  it('holds back a one-letter search', () => {
    expect(apiQuery(filter({ search: 'c' })).has('search')).toBe(false);
  });

  it('keeps the order alphabetical however the list is filtered', () => {
    expect(apiQuery(filter({ province: 'WC' })).get('sort')).toBe('name_asc');
  });
});
