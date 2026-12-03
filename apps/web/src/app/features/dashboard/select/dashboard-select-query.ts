/**
 * The state of the dashboard picker, and its translation into both the URL a
 * visitor can share and the query string `GET /api/profile/municipalities`
 * expects.
 *
 * Kept apart from the component for the same reason `explore-query.ts` is: the
 * address bar and the endpoint have to agree on these names, and that
 * agreement is worth a test rather than a careful read.
 *
 * A search, two filters and a page. No sort, no score filter and no
 * rows-per-page control. The grid is alphabetical on purpose (see
 * {@link dashboardSelectListUrl}), and it is not narrowed by score for the
 * same reason: a picker that sorts or sifts by band is a league table again.
 * It is also cards rather than a table, where a rows-per-page control on nine
 * of them is a setting nobody came here to change. No year either: the
 * sidenav beside it reads the latest period, and a grid on another one would
 * show a score the overview it links to does not.
 */
import { MIN_SEARCH_LENGTH } from '../../explore/search-card/explore-query';

/**
 * How many cards a page of the picker holds.
 *
 * The same twelve Explore uses. Both are the same card in the same
 * `auto-fill` grid, so a page that is a comfortable read on one is a
 * comfortable read on the other, and two numbers here would only drift.
 */
export const DASHBOARD_SELECT_PAGE_SIZE = 12;

export interface DashboardSelectFilter {
  readonly search: string;
  /** A `municipality_type.code` such as `metro`. Null means every type. */
  readonly type: string | null;
  /** Province abbreviation, e.g. `WC`. Null means every province. */
  readonly province: string | null;
  readonly page: number;
}

export const EMPTY_DASHBOARD_SELECT_FILTER: DashboardSelectFilter = {
  search: '',
  type: null,
  province: null,
  page: 1,
};

/**
 * Reads the picker's state back out of the router's query parameters.
 *
 * A page of `0` or `banana` becomes 1 rather than being passed on: the
 * endpoint answers a page below one with a 422, which would turn a mangled
 * link into an error screen instead of the first page.
 *
 * The type and province are passed through unchecked. The API
 * validates them, the select boxes offer only what `/lookups` lists, and a
 * stale value from an old link simply matches nothing, which the empty state
 * already explains.
 */
export function dashboardSelectFilterFrom(params: {
  get(name: string): string | null;
}): DashboardSelectFilter {
  const page = Number(params.get('page'));

  return {
    search: params.get('search') ?? '',
    type: params.get('type') || null,
    province: params.get('province') || null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/**
 * The query parameters for the address bar, holding only what was set.
 *
 * Page 1 and every unset filter are left out, so the picker as everybody
 * arrives at it is `/dashboard` rather than `/dashboard?page=1`, and the back
 * button does not have to walk through two URLs for the same screen.
 *
 * @returns Empty for the unfiltered first page, which the router renders as a
 *   path with no query string at all.
 */
export function dashboardSelectQueryParams(
  filter: DashboardSelectFilter,
): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.type) params['type'] = filter.type;
  if (filter.province) params['province'] = filter.province;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * Whether the visitor has narrowed the list.
 *
 * What separates "nothing has been published yet" from "nothing matches",
 * which an empty page cannot do on its own. A search too short to be sent
 * does not count, since the list on screen is not narrowed by it.
 */
export function isDashboardSelectFiltered(filter: DashboardSelectFilter): boolean {
  return (
    filter.search.trim().length >= MIN_SEARCH_LENGTH ||
    filter.type !== null ||
    filter.province !== null
  );
}

/**
 * The API path for one page of the picker.
 *
 * `sort=name_asc` is sent explicitly even though it is also the endpoint's
 * default. The grid used to ask for `sort=rank`, strongest first, and the
 * site has since stopped ranking municipalities against each other; spelling
 * the order out means a change to the endpoint's default cannot quietly put a
 * league table back on this screen. It also keeps the grid in the same order
 * as the sidenav's "Municipal Dashboards" group beside it.
 *
 * `page` and `pageSize` are always both sent. Their absence is what the
 * endpoint reads as "the whole register", so sending one without the other
 * would hand the picker every municipality there is.
 *
 * A search shorter than `MIN_SEARCH_LENGTH` is dropped rather than sent, as
 * Explore does: the box keeps what was typed, but a lone `c` would come back
 * as a 422 and put an error where the grid should be.
 */
export function dashboardSelectListUrl(filter: DashboardSelectFilter): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= MIN_SEARCH_LENGTH) query.set('search', search);
  if (filter.type) query.set('type', filter.type);
  if (filter.province) query.set('province', filter.province);
  query.set('sort', 'name_asc');
  query.set('page', String(filter.page));
  query.set('pageSize', String(DASHBOARD_SELECT_PAGE_SIZE));

  return `/profile/municipalities?${query.toString()}`;
}
