/**
 * The state of the Invitations tab, and its translation into both the URL an
 * admin can link to and the query string `GET /admin/invitations` expects.
 *
 * The same names as the Users tab (`search`, `role`, `status`, `page`), which
 * is safe because only one tab is on screen at a time and switching drops
 * the other's filters. `view=invitations` is what says which tab it is.
 */

import {
  INVITATION_STATUSES,
  type InvitationStatus,
  type UserRole,
} from '@social-contracts/shared/api-types';
import { ADMIN_USERS_PAGE_SIZE } from './admin-user-query';

export interface AdminInvitationFilter {
  readonly search: string;
  readonly role: UserRole | null;
  /** One status, or null for all three. */
  readonly status: InvitationStatus | null;
  readonly page: number;
}

/**
 * Reads the filter back out of the router's query parameters.
 *
 * `status` is checked against `INVITATION_STATUSES` rather than passed
 * through, because the Users tab writes `active` and `disabled` under the
 * same name, and a link from one tab must not reach the other as a 422.
 */
export function adminInvitationFilterFrom(params: {
  get(name: string): string | null;
}): AdminInvitationFilter {
  const page = Number(params.get('page'));
  const status = params.get('status');

  return {
    search: params.get('search')?.trim() ?? '',
    role: (params.get('role') as UserRole | null) || null,
    status: INVITATION_STATUSES.includes(status as InvitationStatus)
      ? (status as InvitationStatus)
      : null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** Only the parts the admin chose, plus the tab, for the address bar. */
export function adminInvitationQueryParams(
  filter: AdminInvitationFilter,
): Record<string, string> {
  const params: Record<string, string> = { view: 'invitations' };
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.role) params['role'] = filter.role;
  if (filter.status) params['status'] = filter.status;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * The API path for one page of the tab. A one-letter search is dropped for
 * the reason `adminUserListUrl` gives: the endpoint answers it with a 422.
 */
export function adminInvitationListUrl(filter: AdminInvitationFilter): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= 2) query.set('search', search);
  if (filter.role) query.set('role', filter.role);
  if (filter.status) query.set('status', filter.status);
  query.set('page', String(filter.page));
  query.set('pageSize', String(ADMIN_USERS_PAGE_SIZE));

  return `/admin/invitations?${query.toString()}`;
}
