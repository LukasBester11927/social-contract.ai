/**
 * The state of the Publication Management screen, and its translation into
 * both the URL an editor can link to and the query string
 * `GET /admin/publications` expects.
 *
 * Kept apart from the component for the same reason `publication-query.ts`
 * is: the address bar and the endpoint have to agree on these names, and that
 * agreement is worth a test rather than a careful read.
 */

import type { PublicationStatus } from '@social-contracts/shared/api-types';

/** How many rows a page shows. */
export const ADMIN_PUBLICATIONS_PAGE_SIZE = 20;

export interface AdminPublicationFilter {
  readonly search: string;
  /** A single `PUBLICATION_STATUSES` value, or null for every status. */
  readonly status: PublicationStatus | null;
  /** A single `PUBLICATION_TYPE_CODES` value, or null for every type. */
  readonly type: string | null;
  /** A single `PUBLICATION_CATEGORIES` code, or null for every category. */
  readonly category: string | null;
  readonly page: number;
}

export const EMPTY_ADMIN_PUBLICATION_FILTER: AdminPublicationFilter = {
  search: '',
  status: null,
  type: null,
  category: null,
  page: 1,
};

/**
 * Reads the filter back out of the router's query parameters.
 *
 * Nothing is trusted. A `page` of `0`, `-3` or `banana` becomes 1 rather than
 * reaching the API, which answers a page below one with a 422 and would turn
 * a mangled link into an error screen.
 *
 * Status, type and category are passed through unchecked: the API validates
 * all three against the lists the check constraints use, and duplicating
 * those lists here only means the two can disagree.
 */
export function adminPublicationFilterFrom(params: {
  get(name: string): string | null;
}): AdminPublicationFilter {
  const page = Number(params.get('page'));

  return {
    search: params.get('search')?.trim() ?? '',
    status: (params.get('status') as PublicationStatus | null) || null,
    type: params.get('type') || null,
    category: params.get('category') || null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/**
 * Only the parts the editor actually chose, for the address bar.
 *
 * Page one is left out so that clearing a filter gives a bare
 * `/dashboard/admin/publications` rather than one carrying `page=1`, and so
 * the first page has exactly one URL instead of two.
 */
export function adminPublicationQueryParams(
  filter: AdminPublicationFilter,
): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.status) params['status'] = filter.status;
  if (filter.type) params['type'] = filter.type;
  if (filter.category) params['category'] = filter.category;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * The API path for one page of the management list.
 *
 * No `status` means every status, drafts included, which is the point of this
 * list existing alongside the public one.
 *
 * A search shorter than two characters is dropped rather than sent: the
 * endpoint's schema sets `min(2)` and would answer 422, which is a strange
 * thing to show someone who has typed one letter and is still going.
 */
export function adminPublicationListUrl(filter: AdminPublicationFilter): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= 2) query.set('search', search);
  if (filter.status) query.set('status', filter.status);
  if (filter.type) query.set('type', filter.type);
  if (filter.category) query.set('category', filter.category);
  query.set('page', String(filter.page));
  query.set('pageSize', String(ADMIN_PUBLICATIONS_PAGE_SIZE));

  return `/admin/publications?${query.toString()}`;
}
