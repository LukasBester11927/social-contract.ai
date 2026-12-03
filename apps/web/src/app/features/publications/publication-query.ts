/**
 * The state of the publications page, and its translation into both the URL
 * the visitor can share and the query string the API expects.
 *
 * Kept apart from the component for the same reason `explore-query.ts` is: the
 * address bar and `GET /api/publications` have to agree on these names, and
 * that agreement is worth a test rather than a careful read.
 */

/** How many cards a page shows. The design draws five, then the pager. */
export const PUBLICATIONS_PAGE_SIZE = 5;

/**
 * How many the dashboard library shows instead.
 *
 * Its own number because the two pages draw the same documents in different
 * shapes: the public page is a single column of wide cards under a category
 * rail, and the dashboard is a responsive grid.
 *
 * Twelve rather than a rounder ten because the grid's column count is not
 * fixed: it is whatever fits, which is one card on a phone and up to four on
 * a wide monitor. Twelve divides by every one of those, so a full page is
 * always whole rows. Nine was two rows of four and a lone card stranded on a
 * third. Anything capable of a fifth column would strand one again, which is
 * why `.grid` stops at four.
 */
export const DASHBOARD_PUBLICATIONS_PAGE_SIZE = 12;

export interface PublicationFilter {
  readonly search: string;
  /** A `PUBLICATION_CATEGORIES` code, or null for every category. */
  readonly category: string | null;
  readonly page: number;
}

export const EMPTY_PUBLICATION_FILTER: PublicationFilter = {
  search: '',
  category: null,
  page: 1,
};

/**
 * Reads the filter back out of the router's query parameters.
 *
 * Everything is optional and nothing is trusted. A `page` of `0`, `-3` or
 * `banana` becomes 1 rather than reaching the API, which answers a page below
 * one with a 422 and would turn a mangled link into an error screen.
 *
 * The category is not checked against the taxonomy here. The API validates it
 * and returns 422, and duplicating the list in the browser only means the two
 * can disagree.
 */
export function publicationFilterFrom(params: {
  get(name: string): string | null;
}): PublicationFilter {
  const page = Number(params.get('page'));

  return {
    search: params.get('search')?.trim() ?? '',
    category: params.get('category') || null,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/**
 * Only the parts the visitor actually chose, for the address bar.
 *
 * Page one is left out so that clearing a filter gives a bare `/publications`
 * rather than one carrying `page=1`, and so the first page has exactly one
 * URL instead of two.
 */
export function publicationQueryParams(
  filter: PublicationFilter,
): Record<string, string> {
  const params: Record<string, string> = {};
  const search = filter.search.trim();

  if (search) params['search'] = search;
  if (filter.category) params['category'] = filter.category;
  if (filter.page > 1) params['page'] = String(filter.page);

  return params;
}

/**
 * The API path for one page of the library.
 *
 * A search shorter than two characters is dropped rather than sent: the
 * endpoint's schema sets `min(2)` and would answer 422, which is a strange
 * thing to show someone who has typed one letter and is still going.
 *
 * @param pageSize Deliberately not part of {@link PublicationFilter}. The
 *   filter is what goes in the address bar and what a visitor shares; how
 *   many cards the page happens to draw is the screen's business, and putting
 *   it in the URL would give one page of results two links.
 */
export function publicationListUrl(
  filter: PublicationFilter,
  pageSize: number = PUBLICATIONS_PAGE_SIZE,
): string {
  const query = new URLSearchParams();
  const search = filter.search.trim();

  if (search.length >= 2) query.set('search', search);
  if (filter.category) query.set('category', filter.category);
  query.set('page', String(filter.page));
  query.set('pageSize', String(pageSize));

  return `/publications?${query.toString()}`;
}
