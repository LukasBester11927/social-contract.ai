import { describe, expect, it } from 'vitest';
import {
  ADMIN_MUNICIPALITIES_PAGE_SIZE,
  adminMunicipalityFilterFrom,
  adminMunicipalityListUrl,
  adminMunicipalityQueryParams,
  EMPTY_ADMIN_MUNICIPALITY_FILTER,
} from './admin-municipality-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

describe('adminMunicipalityFilterFrom', () => {
  it('reads an empty parameter map as the empty filter', () => {
    expect(adminMunicipalityFilterFrom(params({}))).toEqual(
      EMPTY_ADMIN_MUNICIPALITY_FILTER,
    );
  });

  it('reads every filter back out', () => {
    expect(
      adminMunicipalityFilterFrom(
        params({
          search: 'swartland',
          province: 'WC',
          type: 'local',
          status: 'draft',
          page: '3',
        }),
      ),
    ).toEqual({
      search: 'swartland',
      province: 'WC',
      type: 'local',
      status: 'draft',
      page: 3,
    });
  });

  it('trims the search', () => {
    expect(adminMunicipalityFilterFrom(params({ search: '  kouga  ' })).search).toBe(
      'kouga',
    );
  });

  it.each(['0', '-3', 'banana', '1.5'])('falls back to page 1 for %s', (page) => {
    expect(adminMunicipalityFilterFrom(params({ page })).page).toBe(1);
  });

  it('ignores a status outside the pair the endpoint knows', () => {
    // Anything else would be a 422 from the schema, which turns a mangled
    // link into an error screen instead of an unfiltered list.
    expect(
      adminMunicipalityFilterFrom(params({ status: 'archived' })).status,
    ).toBeNull();
  });
});

describe('adminMunicipalityQueryParams', () => {
  it('leaves page one out, so the first page has one URL', () => {
    expect(
      adminMunicipalityQueryParams({ ...EMPTY_ADMIN_MUNICIPALITY_FILTER, page: 1 }),
    ).toEqual({});
  });

  it('carries the filters that were chosen', () => {
    expect(
      adminMunicipalityQueryParams({
        search: 'kouga',
        province: 'EC',
        type: 'local',
        status: 'published',
        page: 2,
      }),
    ).toEqual({
      search: 'kouga',
      province: 'EC',
      type: 'local',
      status: 'published',
      page: '2',
    });
  });
});

describe('adminMunicipalityListUrl', () => {
  it('always asks for a page and a size', () => {
    expect(adminMunicipalityListUrl(EMPTY_ADMIN_MUNICIPALITY_FILTER)).toBe(
      `/admin/municipalities?page=1&pageSize=${ADMIN_MUNICIPALITIES_PAGE_SIZE}`,
    );
  });

  it('drops a one-character search rather than sending a 422', () => {
    const url = adminMunicipalityListUrl({
      ...EMPTY_ADMIN_MUNICIPALITY_FILTER,
      search: 'k',
    });

    expect(url).not.toContain('search');
  });

  it('sends a search of two characters', () => {
    expect(
      adminMunicipalityListUrl({ ...EMPTY_ADMIN_MUNICIPALITY_FILTER, search: 'ko' }),
    ).toContain('search=ko');
  });

  it('sends no status when both are wanted', () => {
    expect(adminMunicipalityListUrl(EMPTY_ADMIN_MUNICIPALITY_FILTER)).not.toContain(
      'status',
    );
  });
});
