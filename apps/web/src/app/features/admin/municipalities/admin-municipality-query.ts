/**
 * The state of the Municipality Management screen, and its translation into
 * both the URL an administrator can link to and the query string
 * `GET /admin/municipalities` expects.
 *
 * Kept apart from the component for the same reason
 * `admin-publication-query.ts` is: the address bar and the endpoint have to
 * agree on these names, and that agreement is worth a test rather than a
 * careful read.
 */

/** How many rows a page shows. */
export const ADMIN_MUNICIPALITIES_PAGE_SIZE = 20;

/** What the register can be narrowed to. Null everywhere means no filter. */
export interface AdminMunicipalityFilter {
  readonly search: string;
  /** A province code or abbreviation, or null for every province. */
  readonly province: string | null;
  /** A `municipality_type.code`, or null for every type. */
  readonly type: string | null;
  /** `published`, `draft`, or null for both. */
  readonly status: 'published' | 'draft' | null;
  readonly page: number;
}

export const EMPTY_ADMIN_MUNICIPALITY_FILTER: AdminMunicipalityFilter = {
  search: '',
  province: null,
  type: null,
  status: null,
  page: 1,
};

/**
 * Reads the filter back out of the router's query parameters.
 *
 * Nothing is trusted. A `page` of `0`, `-3` or `banana` becomes 1 rather
 * than reaching the API, which answers a page below one with a 422 and would
 * turn a mangled link into an error screen.
 *
 * `status` is the one value checked against a list, because it is the one
 * the API takes as an enum: an unrecognised one would be a 422 rather than
 * the harmless empty result a stale province code gives.
 */
export function adminMunicipalityFilterFrom(params: {
  get(name: string): string | null;
}): AdminMunicipalityFilter {
  const page = Number(params.get('page'));
  const status = params.get('status');

  return {
    search: params.get('search')?.trim() ?? '',
    province: params.get('province') || null,
    type: params.get('type') || null,
    status: status === 'published' || status === 'draft' ? status : null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/**
 * Only the parts the administrator actually chose, for the address bar.
 *
 * Page one is left out so that clearing a filter gives a bare
 * `/dashboard/admin/municipalities` rather than one carrying `page=1`, and
 * so the first page has exactly one URL instead of two.
 */
export function adminMunicipalityQueryParams(
  filter: AdminMunicipalityFilter,
): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.province) params['province'] = filter.province;
  if (filter.type) params['type'] = filter.type;
  if (filter.status) params['status'] = filter.status;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * The API path for one page of the register.
 *
 * No `status` means both, which is the point of this list existing beside
 * the public one.
 *
 * A search shorter than two characters is dropped rather than sent: the
 * endpoint's schema sets `min(2)` and would answer 422, which is a strange
 * thing to show someone who has typed one letter and is still going.
 */
export function adminMunicipalityListUrl(filter: AdminMunicipalityFilter): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= 2) query.set('search', search);
  if (filter.province) query.set('province', filter.province);
  if (filter.type) query.set('type', filter.type);
  if (filter.status) query.set('status', filter.status);
  query.set('page', String(filter.page));
  query.set('pageSize', String(ADMIN_MUNICIPALITIES_PAGE_SIZE));

  return `/admin/municipalities?${query.toString()}`;
}
