import { HttpClient, httpResource, type HttpResourceRef } from '@angular/common/http';
import { Injectable, inject, type ResourceRef, type Signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { forkJoin, map } from 'rxjs';
import type {
  MunicipalityListResponse,
  MunicipalityOptionsResponse,
  MunicipalityStatsResponse,
} from '@social-contracts/shared/api-types';
import {
  dashboardSelectListUrl,
  type DashboardSelectFilter,
} from '../features/dashboard/select/dashboard-select-query';
import {
  EXPLORE_PAGE_SIZE,
  exploreListUrl,
  municipalityCodesUrl,
  type MunicipalityFilter,
} from '../features/explore/search-card/explore-query';
import type { MonthRange } from './period-range';
import { bandCountUrl, showcaseUrl } from '../features/explore/showroom/showroom-data';

/** `GET /api/municipalities`, the register and the lists drawn from it. */
@Injectable({ providedIn: 'root' })
export class MunicipalitiesService {
  private readonly http = inject(HttpClient);

  /**
   * An empty first page, so a template can read `items()` and `meta()` before
   * the first response lands without a null check on every line.
   */
  private static readonly empty: MunicipalityListResponse = {
    items: [],
    meta: {
      page: 1,
      pageSize: EXPLORE_PAGE_SIZE,
      totalItems: 0,
      totalPages: 1,
    },
    period: null,
  };

  /**
   * The overview tab before the first response lands.
   *
   * Every score-bearing field is already null here, the same shape a real
   * municipality with nothing published yet comes back as. A template that
   * handles the real "not scored" response for free handles this loading
   * state too, rather than needing a second, throwaway kind of emptiness.
   */
  static readonly emptyStats: MunicipalityStatsResponse = {
    access: 'preview',
    period: null,
    periods: [],
    header: {
      id: '',
      code: '',
      name: '',
      slug: '',
      seatTown: null,
      websiteUrl: null,
      mapUrl: null,
      latitude: null,
      longitude: null,
      population: null,
      householdCount: null,
      gdpRand: null,
      coreEconomicSectors: null,
      summary: null,
      type: { code: '', name: '', shortLabel: '' },
      province: { code: '', abbreviation: '', name: '', slug: '' },
    },
    score: {
      value: null,
      valueOutOf100: null,
      assessment: null,
      source: 'stored',
      band: null,
      classification: null,
      previousValue: null,
      change: null,
      reportDate: null,
      basis: null,
      changePercent: null,
    },
    pillars: null,
    trend: null,
    trendGranularity: 'annual',
    growth: null,
    serviceDelivery: null,
    narrative: null,
    insights: null,
    peers: null,
  };

  /**
   * One page of Explore's filtered results.
   *
   * @param filter Read inside the request computation, so callers pass the
   *   signal itself rather than its value.
   * @param page Likewise a signal: paging must refetch.
   * @returns A resource whose value is an empty page until the first response.
   */
  list(
    filter: Signal<MunicipalityFilter>,
    page: Signal<number>,
  ): HttpResourceRef<MunicipalityListResponse | undefined> {
    return httpResource<MunicipalityListResponse>(
      () => exploreListUrl(filter(), page()),
      { defaultValue: MunicipalitiesService.empty },
    );
  }

  /**
   * The municipalities Explore's scorecard preview steps through.
   *
   * @returns A resource whose value is an empty page until the first response.
   */
  showcase(): HttpResourceRef<MunicipalityListResponse | undefined> {
    return httpResource<MunicipalityListResponse>(() => showcaseUrl(), {
      defaultValue: MunicipalitiesService.empty,
    });
  }

  /**
   * How many municipalities sit in each score band for the latest period.
   *
   * One request per band, run together, reading only `meta.totalItems`. There
   * are four bands, and a counting endpoint would have to duplicate the
   * list's filter handling to save three small requests.
   *
   * @param bands A signal, since the bands arrive with the lookups and no
   *   request is made while the list is still empty.
   * @returns Counts in the order the bands were given. Empty until every
   *   request has answered, and empty again if any of them fails.
   */
  bandCounts(bands: Signal<readonly string[]>): ResourceRef<readonly number[]> {
    return rxResource({
      params: () => (bands().length > 0 ? bands() : undefined),
      stream: ({ params }) =>
        forkJoin(
          params.map((band) =>
            this.http
              .get<MunicipalityListResponse>(bandCountUrl(band))
              .pipe(map((page) => page.meta.totalItems)),
          ),
        ),
      defaultValue: [],
    });
  }

  /**
   * A named set of municipalities, for Recently viewed.
   *
   * No request at all while the list is empty, which is the state of a first
   * visit: the request computation returns undefined, and `httpResource`
   * leaves the resource on its default value rather than asking the API for
   * nothing.
   *
   * @param codes Demarcation codes, read inside the request computation.
   * @returns A resource whose items come back in the API's own order, not the
   *   order the codes were given in.
   */
  byCodes(
    codes: Signal<readonly string[]>,
  ): HttpResourceRef<MunicipalityListResponse | undefined> {
    return httpResource<MunicipalityListResponse>(
      () => (codes().length > 0 ? municipalityCodesUrl(codes()) : undefined),
      { defaultValue: MunicipalitiesService.empty },
    );
  }

  /**
   * The overview tab (and the public preview) for one municipality.
   *
   * `optionalAuth` on the API side means the same call answers both a
   * signed-in visitor and an anonymous one; which they get back is the
   * response's own `access` field, not something this method decides.
   *
   * @param code A signal, since which municipality the dashboard shows is
   *   read off a URL that may not name one. Undefined leaves the resource on
   *   its default value instead of asking the API for `/municipalities//stats`.
   * @param months The dashboard's window, `YYYY-MM` to `YYYY-MM`: the API
   *   reports on the newest period inside it. Undefined, or no signal at all,
   *   lets the API choose the newest period the municipality has data in.
   * @param userId The signed-in account, read only so that a different one
   *   asks again. The response depends on who is asking (preview or full,
   *   and whether they may open it at all), and without this a sign-in as
   *   somebody else on the same code kept the last account's answer.
   * @returns A resource whose value carries every score-bearing field as
   *   null until that municipality has a published score for the period,
   *   the same shape the pre-load default already uses.
   */
  stats(
    code: Signal<string | undefined>,
    months?: Signal<MonthRange | undefined>,
    userId?: Signal<string | undefined>,
  ): HttpResourceRef<MunicipalityStatsResponse> {
    return httpResource<MunicipalityStatsResponse>(
      () => {
        const value = code();
        const range = months?.();
        userId?.();

        if (!value) {
          return undefined;
        }

        const params: Record<string, string> = range
          ? { from: range.from, to: range.to }
          : {};

        return { url: `/municipalities/${value}/stats`, params };
      },
      { defaultValue: MunicipalitiesService.emptyStats },
    );
  }

  /**
   * The public profile at `/explore/:slug`: the preview shape of
   * {@link stats}, looked up by slug because that is what Explore links by.
   *
   * Always the preview, whoever is signed in. That is the endpoint's rule,
   * and it is why this is not {@link stats} with a different key: a signed-in
   * client reads its full page from the dashboard.
   *
   * @param slug Undefined asks nothing, as with {@link stats}.
   * @returns A resource on {@link emptyStats} until it answers, and in an
   *   error state (a 404) for a slug no published municipality has.
   */
  profile(
    slug: Signal<string | undefined>,
  ): HttpResourceRef<MunicipalityStatsResponse> {
    return httpResource<MunicipalityStatsResponse>(
      () => {
        const value = slug();
        return value
          ? `/municipalities/by-slug/${encodeURIComponent(value)}/stats`
          : undefined;
      },
      { defaultValue: MunicipalitiesService.emptyStats },
    );
  }

  /**
   * The municipalities the signed-in caller may open a dashboard for, from
   * `GET /profile/municipalities`: the ones an admin has assigned the
   * account, or the whole register for an admin. That rule is the
   * endpoint's, not this method's.
   *
   * Its own call rather than the public `GET /municipalities`, because the
   * two answer different questions. Reading the register here instead would
   * put the access rule in this file.
   *
   * @param userId The signed-in account. The URL is the same for everybody
   *   and the answer is not, so this is what makes a sign-in as somebody
   *   else ask again: with a constant URL the list was fetched once per tab
   *   and the next account was shown the last one's municipalities.
   *   Undefined asks nothing and drops the list back to empty, which is what
   *   signing out should leave behind.
   * @returns A resource whose value is an empty page until the first
   *   response, the same shape {@link stats}'s pre-load default uses. Empty
   *   afterwards means nothing is assigned to the account.
   */
  mine(
    userId: Signal<string | undefined>,
  ): HttpResourceRef<MunicipalityListResponse | undefined> {
    return httpResource<MunicipalityListResponse>(
      () => (userId() ? '/profile/municipalities' : undefined),
      { defaultValue: MunicipalitiesService.empty },
    );
  }

  /**
   * One alphabetical page of the same list, for the `/dashboard` picker.
   *
   * Its own request rather than a slice of {@link mine}, because the two
   * callers want different shapes off one endpoint: the rail wants every
   * municipality at once, and the grid wants twelve at a time. Paging
   * {@link mine} would page the rail with it.
   *
   * @param filter The picker's search, filters and page, as a signal so that
   *   changing any of them refetches.
   * @returns A resource whose value is an empty page until the first response.
   *   Empty afterwards means an empty register, or a filter that matched
   *   nothing, never an account without access.
   */
  minePage(
    filter: Signal<DashboardSelectFilter>,
  ): HttpResourceRef<MunicipalityListResponse | undefined> {
    return httpResource<MunicipalityListResponse>(
      () => dashboardSelectListUrl(filter()),
      { defaultValue: MunicipalitiesService.empty },
    );
  }

  /**
   * The whole register as dropdown options, for a form that has to name a
   * municipality.
   *
   * A method rather than a field, so the request is made by whoever asks for
   * it. A few hundred rows is not much, but it is not something every visitor
   * should download in case a dialog they never open needs it. The endpoint
   * sends `Cache-Control: public, max-age=300`, so asking twice costs once.
   *
   * @returns A resource whose value is an empty list until the first response.
   */
  options(): HttpResourceRef<MunicipalityOptionsResponse | undefined> {
    return httpResource<MunicipalityOptionsResponse>(() => '/municipalities/options', {
      defaultValue: { items: [] },
    });
  }
}
