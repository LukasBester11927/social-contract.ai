/**
 * The state of the User Management screen, and its translation into both the
 * URL an admin can link to and the query string `GET /admin/users` expects.
 *
 * Kept apart from the component for the same reason `publication-query.ts`
 * is: the address bar and the endpoint have to agree on these names, and that
 * agreement is worth a test rather than a careful read.
 */

import type { UserRole } from '@social-contracts/shared/api-types';

/** How many rows a page shows. */
export const ADMIN_USERS_PAGE_SIZE = 20;

/** `active` and `disabled` are the two the endpoint knows; null means both. */
export type AdminUserStatusFilter = 'active' | 'disabled' | null;

export interface AdminUserFilter {
  readonly search: string;
  /** A single `USER_ROLES` value, or null for every role. */
  readonly role: UserRole | null;
  readonly status: AdminUserStatusFilter;
  readonly page: number;
}

export const EMPTY_ADMIN_USER_FILTER: AdminUserFilter = {
  search: '',
  role: null,
  status: null,
  page: 1,
};

/**
 * Reads the filter back out of the router's query parameters.
 *
 * Nothing is trusted. A `page` of `0`, `-3` or `banana` becomes 1 rather than
 * reaching the API, which answers a page below one with a 422 and would turn
 * a mangled link into an error screen.
 *
 * `status` is checked here because it is a closed pair this file owns either
 * way, while `role` is passed through unchecked: the API validates it against
 * `USER_ROLES` and duplicating that list in the browser only means the two
 * can disagree.
 */
export function adminUserFilterFrom(params: {
  get(name: string): string | null;
}): AdminUserFilter {
  const page = Number(params.get('page'));
  const status = params.get('status');

  return {
    search: params.get('search')?.trim() ?? '',
    role: (params.get('role') as UserRole | null) || null,
    status: status === 'active' || status === 'disabled' ? status : null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/**
 * Only the parts the admin actually chose, for the address bar.
 *
 * Page one is left out so that clearing a filter gives a bare
 * `/dashboard/admin/users` rather than one carrying `page=1`, and so the
 * first page has exactly one URL instead of two.
 */
export function adminUserQueryParams(filter: AdminUserFilter): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.role) params['role'] = filter.role;
  if (filter.status) params['status'] = filter.status;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * The API path for one page of the directory.
 *
 * A search shorter than two characters is dropped rather than sent: the
 * endpoint's schema sets `min(2)` and would answer 422, which is a strange
 * thing to show someone who has typed one letter and is still going.
 */
export function adminUserListUrl(filter: AdminUserFilter): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= 2) query.set('search', search);
  if (filter.role) query.set('role', filter.role);
  if (filter.status) query.set('status', filter.status);
  query.set('page', String(filter.page));
  query.set('pageSize', String(ADMIN_USERS_PAGE_SIZE));

  return `/admin/users?${query.toString()}`;
}
