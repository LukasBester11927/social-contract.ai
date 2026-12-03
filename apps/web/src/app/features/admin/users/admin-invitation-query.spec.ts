import { describe, expect, it } from 'vitest';
import {
  adminInvitationFilterFrom,
  adminInvitationListUrl,
  adminInvitationQueryParams,
} from './admin-invitation-query';
import { ADMIN_USERS_PAGE_SIZE } from './admin-user-query';

/** Stands in for the router's `ParamMap`, which is all these functions read. */
function params(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name] ?? null };
}

const EMPTY = { search: '', role: null, status: null, page: 1 } as const;

describe('adminInvitationFilterFrom', () => {
  it('reads an empty parameter map as the empty filter', () => {
    expect(adminInvitationFilterFrom(params({}))).toEqual(EMPTY);
  });

  it('reads every filter back out', () => {
    expect(
      adminInvitationFilterFrom(
        params({ search: 'nomsa', role: 'admin', status: 'expired', page: '2' }),
      ),
    ).toEqual({ search: 'nomsa', role: 'admin', status: 'expired', page: 2 });
  });

  it("ignores the Users tab's statuses rather than sending them on", () => {
    expect(adminInvitationFilterFrom(params({ status: 'disabled' })).status).toBeNull();
  });

  it.each(['0', '-1', 'banana'])('falls back to page 1 for %s', (page) => {
    expect(adminInvitationFilterFrom(params({ page })).page).toBe(1);
  });
});

describe('adminInvitationQueryParams', () => {
  it('always names the tab, and nothing else for the empty filter', () => {
    expect(adminInvitationQueryParams(EMPTY)).toEqual({ view: 'invitations' });
  });

  it('carries what was chosen', () => {
    expect(
      adminInvitationQueryParams({
        search: ' nomsa ',
        role: 'user',
        status: 'revoked',
        page: 3,
      }),
    ).toEqual({
      view: 'invitations',
      search: 'nomsa',
      role: 'user',
      status: 'revoked',
      page: '3',
    });
  });
});

describe('adminInvitationListUrl', () => {
  it('asks for the first page at the directory page size', () => {
    expect(adminInvitationListUrl(EMPTY)).toBe(
      `/admin/invitations?page=1&pageSize=${ADMIN_USERS_PAGE_SIZE}`,
    );
  });

  it('drops a one-letter search the endpoint would refuse', () => {
    expect(adminInvitationListUrl({ ...EMPTY, search: 'n' })).not.toContain('search');
  });

  it('sends the filters by the names the endpoint reads', () => {
    const url = new URL(
      adminInvitationListUrl({
        search: 'nomsa',
        role: 'admin',
        status: 'pending',
        page: 2,
      }),
      'http://x',
    );

    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: 'nomsa',
      role: 'admin',
      status: 'pending',
      page: '2',
      pageSize: String(ADMIN_USERS_PAGE_SIZE),
    });
  });
});
