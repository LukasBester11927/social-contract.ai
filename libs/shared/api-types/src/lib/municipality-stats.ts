import type { Insight } from './narrative';

/**
 * The overview tab, and the public profile preview, from one call.
 *
 * `access` tells the client which shape it received. In `preview` every
 * paid-content field is null, not absent, so the front end renders one
 * component with locked sections instead of two components. Absent fields
 * would force `if (field in response)` checks all over the UI.
 */
export type StatsAccess = 'preview' | 'full';

/**
 * The pillars a `preview` response carries, in the order the public profile
 * lists them under the overall score.
 *
 * Named rather than counted. It used to be "the first four in index order",
 * which made the teaser whatever the catalogue happened to put first; these
 * three are the ones chosen to show a visitor what the index says about a
 * place. The API cuts the list to them, so the withheld pillars never leave
 * the server. `administrative_capacity` is the workbook's "Administrative
 * and Institutional Capacity".
 */
export const PREVIEW_PILLAR_CODES = [
  'financial_management',
  'administrative_capacity',
  'service_delivery',
] as const;

export interface MunicipalityStatsHeader {
  id: string;
  code: string;
  name: string;
  slug: string;
  seatTown: string | null;
  websiteUrl: string | null;
  mapUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  population: number | null;
  householdCount: number | null;
  /**
   * Gross domestic product in rand, as a number. The workbook writes
   * "R 42.0 billion"; formatting it back is the client's job, because the
   * profile block and a comparison table want different wordings of it.
   */
  gdpRand: number | null;
  /** Comma separated, in the order the analyst listed them. */
  coreEconomicSectors: string | null;
  summary: string | null;
  type: { code: string; name: string; shortLabel: string };
  province: { code: string; abbreviation: string; name: string; slug: string };
}

/**
 * Which of the two inputs produced a score on this response.
 *
 * It describes one step, not the whole chain, and the step differs by level:
 *
 * - On a pillar, `calculated` means the weighted mean of its own metric
 *   readings, and `stored` means `sci_pillar_score.score` as the import wrote
 *   it. The fallback is what a scope written by the two older workbook formats
 *   gets, since neither states a metric weight to average by.
 * - On the headline, `calculated` means summed from the pillars in this same
 *   response, and `stored` means read from `sci_score.overall_score`.
 *
 * So a headline marked `calculated` over pillars marked `stored` is not a
 * contradiction: the sum was done here, over scores that were not. Read the
 * pillars for end-to-end provenance; this answers one question per level and
 * answers it exactly.
 */
export type ScoreSource = 'calculated' | 'stored';

export interface StatsScore {
  /** The index on the 0 to 10 scale. */
  value: number | null;
  /**
   * The same index out of 100, which is the headline the workbook prints.
   *
   * Sent as well as `value`, not instead of it: the client's dashboard shows
   * `68.24`, every score column in the database is 0 to 10, and multiplying in
   * the template is how the two come to be rounded differently in two places.
   */
  valueOutOf100: number | null;
  /** The workbook's word for `value`: `Strong`, `Moderately Strong`. */
  assessment: string | null;
  source: ScoreSource;
  band: { code: string; name: string; colourToken: string } | null;
  classification: string | null;
  previousValue: number | null;
  /** Positive is an improvement. */
  change: number | null;
  /**
   * `change` as a percentage of `previousValue`, to one decimal place.
   *
   * The same movement `change` reports, in the unit the overview's growth
   * tile asks for. Sent as a number, not a formatted string: the sign and the
   * per-cent symbol are presentation, and the web app already decides both
   * for the score card.
   *
   * Null when there is no previous score to measure against, and null when
   * that score was 0 rather than an infinity the client would have to guard.
   */
  changePercent: number | null;
  /** Date only, `YYYY-MM-DD`. */
  reportDate: string | null;
  basis: string | null;
}

/**
 * One metric underneath a pillar, as the SCI workbook stated it.
 *
 * The raw reading is two fields because it is two kinds of thing. Most metrics
 * are quantities and arrive in `rawValue`; a couple are scored off a phrase
 * (an audit opinion, a five-year trend) and arrive in `rawValueText`. Exactly
 * one of the two is set, so a client renders whichever it finds.
 */
export interface PillarMetric {
  code: string;
  name: string;
  shortName: string | null;
  /** One of the buckets the schema knows: `percent`, `count`, `ratio`, `score`. */
  unit: string;
  /** The workbook's own wording, such as `% total expenditure`. Null when it stated none. */
  unitLabel: string | null;
  decimalPlaces: number;
  score: number | null;
  rawValue: number | null;
  rawValueText: string | null;
  /** The workbook's word for the score: `Strong`, `Moderately Weak`. */
  assessment: string | null;
  /** This metric's share of its pillar, and of the whole index. */
  weightWithinPillar: number | null;
  effectiveWeight: number | null;
  dataStatus: string;
  /** Flagged in the workbook as one CoGTA reports on in its own right. */
  isCogtaPriority: boolean;
  scoreNote: string | null;
  sourceReference: string | null;
  evidenceReference: string | null;
}

export interface PillarScore {
  pillar: { id: string; code: string; name: string; iconKey: string | null };
  score: number;
  /** The workbook's word for `score`. */
  assessment: string | null;
  source: ScoreSource;
  /** Copied onto the row at import time, so reweighting does not rewrite history. */
  weightApplied: number | null;
  /** `score * weightApplied`, on the 0 to 10 scale. */
  weightedScore: number | null;
  /**
   * This pillar's share of the headline out of 100, the workbook's
   * `Weighted Contribution /100`.
   *
   * Rounded for display like every other figure here, so adding the eight of
   * them up lands within a hundredth of `valueOutOf100` rather than exactly on
   * it: the headline sums the full-precision contributions, as `SUM(D15:D22)`
   * does. Show these, total `valueOutOf100`.
   */
  weightedContribution: number | null;
  /**
   * The share of this pillar's weight that had data behind it, 0 to 1.
   *
   * Null for a pillar imported before the workbook format carried it. A pillar
   * scored on half its metrics reads exactly as solid as one scored on all of
   * them without this.
   */
  dataCompleteness: number | null;
  band: { code: string; name: string; colourToken: string } | null;
  judgement: string | null;
  keyUpdate: string | null;
  /**
   * The metrics behind the score, in workbook order.
   *
   * Empty for a pillar whose readings predate the SCI workbook: the two older
   * formats carry pillar scores with no metric attached to a pillar at all.
   */
  metrics: PillarMetric[];
}

/**
 * Whether the score chart holds years or parts of a year.
 *
 * Decided by the API from the period the response reports on: a period of a
 * year or more makes the chart `annual` and plots only such periods, and
 * anything shorter makes it `monthly` and plots only the shorter ones. The
 * two are never mixed, or a year would plot among the months inside it.
 */
export type TrendGranularity = 'annual' | 'monthly';

/** What the overview's growth figures compare the score with. */
export type GrowthBasis = 'monthly' | 'annual';

/**
 * How far the headline has moved, measured over the span the dashboard is
 * showing rather than always over a year.
 *
 * A window shorter than twelve months compares the period reported on with
 * the one before it. A longer window compares it with the same stretch a year
 * earlier, and falls back to the period before when there is no year-old data
 * to compare with: two months of uploads have no "last year", and a growth
 * tile that says so while a perfectly good previous month sits on the chart
 * is not much use.
 *
 * Separate from {@link StatsScore.change}, which is the workbook's own
 * year-on-year figure and is what the public profile prints.
 */
export interface StatsGrowth {
  /** Which comparison was made, after any fallback. */
  basis: GrowthBasis;
  /**
   * The period compared with. Null when nothing was, and null too when the
   * annual figure came from the workbook's own previous-year score, which
   * names no period this register holds.
   */
  comparedWith: StatsPeriod | null;
  /** On the 0 to 10 scale. */
  previousValue: number | null;
  /** On the 0 to 10 scale. Positive is an improvement. */
  change: number | null;
  /** `change` as a percentage of `previousValue`, to one decimal place. */
  changePercent: number | null;
}

/** One point on the score chart. Any of the three series may be null for a period. */
export interface ScoreTrendPoint {
  periodId: string;
  periodLabel: string;
  /** `YYYY-MM-DD`, both inclusive. What the chart names the point by. */
  periodStart: string;
  periodEnd: string;
  municipality: number | null;
  province: number | null;
  national: number | null;
}

/** The service delivery tiles. Sourced from `metric_value`, not hardcoded. */
export interface ServiceMetric {
  code: string;
  name: string;
  shortName: string | null;
  unit: string;
  /** The source's own wording for the unit, where it gave one. */
  unitLabel: string | null;
  iconKey: string | null;
  decimalPlaces: number;
  score: number | null;
  rawValue: number | null;
  /** Set instead of `rawValue` when the reading is a phrase rather than a quantity. */
  rawValueText: string | null;
  dataStatus: string;
}

export interface StatsNarrative {
  executiveJudgement: string | null;
  riskPosture: string | null;
  primaryUpgradeDriver: string | null;
  primaryRiskDiscount: string | null;
  evidenceBase: string | null;
  movementInterpretation: string | null;
  methodNote: string | null;
}

export interface PeerMunicipality {
  code: string;
  name: string;
  slug: string;
  provinceAbbreviation: string;
  population: number | null;
  score: number | null;
  /** This municipality's score minus the peer's. Positive means we are ahead. */
  gap: number | null;
}

/** A period as the dashboard's selector offers it. */
export interface StatsPeriod {
  id: string;
  /** `2024-07-01 to 2025-06-30`, which is what `year` takes to select it. */
  label: string;
  /** `YYYY-MM-DD`, both inclusive. */
  start: string;
  end: string;
}

export interface MunicipalityStatsResponse {
  access: StatsAccess;
  /** The period this response reports on, or null before anything is published. */
  period: StatsPeriod | null;
  /**
   * Every period the municipality has current data in, newest first: the
   * options of the dashboard's period selector. A period an overlapping
   * upload replaced is not in it. Empty before the first upload.
   */
  periods: StatsPeriod[];
  header: MunicipalityStatsHeader;
  score: StatsScore;
  /**
   * In `full`, every scored pillar. In `preview`, only those named in
   * {@link PREVIEW_PILLAR_CODES} that have a score, in that order, each with its score, band
   * and assessment but with `metrics` empty and `judgement` and `keyUpdate`
   * null: those are the paid detail. Null only on the client's own pre-load
   * default, before any response has arrived.
   */
  pillars: PillarScore[] | null;
  trend: ScoreTrendPoint[] | null;
  /**
   * What `trend` holds, so the chart can name its points without measuring
   * them. `annual` in `preview`, where `trend` is null and nothing was
   * loaded to decide it from.
   */
  trendGranularity: TrendGranularity;
  /** Null in `preview`, and before anything is scored in the window. */
  growth: StatsGrowth | null;
  serviceDelivery: ServiceMetric[] | null;
  narrative: StatsNarrative | null;
  /** Ordered strengths, risks and watch items. Null in `preview`. */
  insights: Insight[] | null;
  peers: PeerMunicipality[] | null;
}
