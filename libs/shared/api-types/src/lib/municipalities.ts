import type { Page } from './pagination';

/**
 * The card shape. Explore, search results, filter results, the province
 * carousels, recently viewed, the National Ranking table and the dashboard's
 * benchmarking table all render this same object, so it is flat and complete
 * by design, not minimal.
 *
 * `score` is null when the municipality has no published score for the
 * selected period. A real state, not an error. A municipality can sit in the
 * register for a year before anyone assesses it.
 */
export interface MunicipalityCard {
  id: string;
  /** `demarcation_code`, for example CPT or BUF. The public identifier. */
  code: string;
  name: string;
  slug: string;
  type: {
    code: string;
    /** Local, District or Metro. */
    shortLabel: string;
  };
  province: {
    code: string;
    abbreviation: string;
    name: string;
  };
  seatTown: string | null;
  /** 0 to 10, two decimals. Null when unscored for this period. */
  score: number | null;
  band: {
    code: string;
    name: string;
    colourToken: string;
  } | null;
  /** The client's own free-text label from the workbook, kept separate from the band name. */
  classification: string | null;
  nationalRank: number | null;
  provincialRank: number | null;
  /** Movement against the previous period. Positive is an improvement. */
  scoreChange: number | null;
  previousScore: number | null;
}

export type MunicipalitySort =
  'name_asc' | 'name_desc' | 'score_desc' | 'score_asc' | 'rank';

export interface MunicipalityListQuery {
  search?: string;
  /** Municipality type codes, comma separated. */
  type?: string;
  /** Province abbreviations, comma separated, for example `WC,EC`. */
  province?: string;
  /** Score band codes, comma separated. */
  band?: string;
  /** Reporting period label. Defaults to the latest published period. */
  year?: string;
  sort?: MunicipalitySort;
  /** Explicit demarcation codes, comma separated. Used by recently viewed. */
  codes?: string;
  page?: number;
  pageSize?: number;
}

export interface MunicipalityListResponse extends Page<MunicipalityCard> {
  /**
   * The period the scores in this page came from. Echoed back so the client
   * can label the list without guessing, and so it knows what the default
   * resolved to. Null when no period has been published yet.
   */
  period: { id: string; label: string } | null;
}

/**
 * The register reduced to what a dropdown needs.
 *
 * Its own shape rather than {@link MunicipalityCard} because the card carries
 * a score, a band and two ranks, and a select showing 257 names has no use for
 * any of it. At that row count the difference is the whole payload.
 */
export interface MunicipalityOption {
  /** `demarcation_code`, the value a form should submit. */
  code: string;
  name: string;
  /** Two-letter abbreviation, shown after the name to tell namesakes apart. */
  provinceAbbreviation: string;
}

/**
 * Every published municipality, unpaged.
 *
 * Unpaged on purpose, as the map pins are: a dropdown missing the last 157
 * municipalities is not a dropdown. The register is a few hundred rows and
 * changes when the Demarcation Board redraws boundaries, so this is cheap to
 * send and safe to cache.
 */
export interface MunicipalityOptionsResponse {
  items: MunicipalityOption[];
}

/**
 * The dashboards an account can open, as the shape a switcher needs.
 *
 * Cards, not options, because the switcher shows a score badge beside every
 * name. Unpaged for the same reason the options list is.
 *
 * Not what `GET /api/profile/municipalities` answers with any more: that route
 * serves two callers with different needs, so it sends a
 * {@link MunicipalityListResponse} and the paging metadata the picker's pager
 * is drawn from. This shape is what `listDashboardMunicipalities` still
 * returns.
 *
 * Today this is every published municipality for every signed-in account.
 * The list is per-account in shape so that the client does not have to change
 * when entitlement starts narrowing it, only shorten.
 */
export interface ProfileMunicipalitiesResponse {
  items: MunicipalityCard[];
  /**
   * The period the scores came from, echoed back so the switcher's badges can
   * be labelled without a second call. Null before the first import.
   */
  period: { id: string; label: string } | null;
}
