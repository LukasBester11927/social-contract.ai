/**
 * The state of the Explore search card, and its translation into both the URL
 * a visitor can share and the query string `GET /api/municipalities` expects.
 *
 * Kept apart from the component because it is the one piece of the card with
 * behaviour worth pinning down: the Explore list, the shareable URL and the
 * API all have to agree on these parameter names, and that agreement is worth
 * a test rather than a careful read.
 */

/** `all` is the unfiltered segment, and is never sent to the API. */
export type MunicipalityTypeFilter = 'all' | 'local' | 'district' | 'metro';

/**
 * The orders a visitor may put the list in. Alphabetical only: the site does
 * not rank municipalities against each other, so `score_desc` and
 * `score_asc` are not offered even though `GET /api/municipalities` accepts
 * them.
 */
export const EXPLORE_SORTS = ['name_asc', 'name_desc'] as const;

export type ExploreSort = (typeof EXPLORE_SORTS)[number];

/** How many cards the filtered results grid shows at a time. */
export const EXPLORE_PAGE_SIZE = 12;

/**
 * The shortest term the API will search on.
 *
 * `municipalityListSchema` rejects a single character with a 422: one letter
 * matches most of the register and makes the trigram index useless. The card
 * still lets it be typed, so the guard has to live here too.
 */
export const MIN_SEARCH_LENGTH = 2;

export interface MunicipalityFilter {
  readonly search: string;
  readonly type: MunicipalityTypeFilter;
  /** Province abbreviation, e.g. `WC`. Null means every province. */
  readonly province: string | null;
  readonly sort: ExploreSort | null;
}

export const EMPTY_FILTER: MunicipalityFilter = {
  search: '',
  type: 'all',
  province: null,
  sort: null,
};

/**
 * Only the filters the visitor actually set.
 *
 * Defaults are left out so that arriving from the home page with nothing
 * chosen gives a bare `/explore`, and so the URL never claims a filter the
 * visitor did not pick. Whitespace-only searches count as nothing.
 *
 * @param page Left out at 1, so the unfiltered list has one URL rather than
 *   one per way of arriving at it.
 * @returns Empty when no filter is set, which the router renders as a path
 *   with no query string at all.
 */
export function exploreQueryParams(
  filter: MunicipalityFilter,
  page = 1,
): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.type !== 'all') params['type'] = filter.type;
  if (filter.province) params['province'] = filter.province;
  if (filter.sort) params['sort'] = filter.sort;
  if (page > 1) params['page'] = String(page);

  return params;
}

/**
 * Reads the filter back out of the router's query parameters.
 *
 * The type segment is checked against its own list, because an unknown value
 * there would leave every segment unlit and the control looking broken. The
 * sort is checked too, so an old link carrying `sort=score_desc` opens the
 * list in name order rather than as a league table. The province is passed
 * through untouched: the API validates it.
 *
 * A `band` left in an old link is ignored, as a `year` is. Explore no longer
 * filters by score.
 *
 * A `year` in the URL is ignored. Explore always shows the latest period,
 * which is what the API serves when no `year` is sent, so a link shared before
 * the period pill was removed opens on current data rather than an old year.
 */
export function exploreFilterFrom(params: {
  get(name: string): string | null;
}): MunicipalityFilter {
  const type = params.get('type');
  const sort = params.get('sort');

  return {
    search: params.get('search') ?? '',
    type: type === 'local' || type === 'district' || type === 'metro' ? type : 'all',
    province: params.get('province') || null,
    sort: EXPLORE_SORTS.find((value) => value === sort) ?? null,
  };
}

/**
 * The page number in the URL.
 *
 * A page of `0` or `banana` becomes 1 rather than being passed on: the
 * endpoint answers a page below one with a 422, which would turn a mangled
 * link into an error screen instead of the first page.
 */
export function explorePageFrom(params: { get(name: string): string | null }): number {
  const page = Number(params.get('page'));
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/**
 * Whether the visitor has narrowed anything.
 *
 * This is what decides the shape of the whole page: unfiltered, Explore is a
 * set of browsing rails, and the moment one filter is set it becomes a results
 * grid. `sort` counts, because sorting an unfiltered register is still a
 * question about a list rather than a request to browse.
 */
export function isExploreFiltered(filter: MunicipalityFilter): boolean {
  return (
    filter.search.trim().length > 0 ||
    filter.type !== 'all' ||
    filter.province !== null ||
    filter.sort !== null
  );
}

/**
 * The API path for one page of filtered results.
 *
 * A search shorter than {@link MIN_SEARCH_LENGTH} is dropped rather than sent.
 * The visitor keeps what they typed, but a lone `c` would come back as a 422
 * the moment it was typed, and an error where the list should be reads as a
 * broken page rather than as "keep going".
 *
 * `sort` is only sent when chosen, so an unsorted list gets the API's own
 * default (`name_asc`) instead of this file deciding it a second time.
 */
export function exploreListUrl(filter: MunicipalityFilter, page: number): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= MIN_SEARCH_LENGTH) query.set('search', search);
  if (filter.type !== 'all') query.set('type', filter.type);
  if (filter.province) query.set('province', filter.province);
  if (filter.sort) query.set('sort', filter.sort);
  query.set('page', String(page));
  query.set('pageSize', String(EXPLORE_PAGE_SIZE));

  return `/municipalities?${query.toString()}`;
}

/**
 * The API path for a named set of municipalities, in no particular order.
 *
 * Used by Recently viewed, which knows demarcation codes and nothing else.
 * The response comes back in the API's sort order rather than the order asked
 * for, so the caller re-sorts if the order matters.
 */
export function municipalityCodesUrl(codes: readonly string[]): string {
  const query = new URLSearchParams({
    codes: codes.join(','),
    pageSize: String(codes.length),
  });

  return `/municipalities?${query.toString()}`;
}
