/**
 * Reference data that fills the filter row, the legend and the metric
 * catalogue. One response so a page load spends a single round trip instead
 * of six.
 *
 * Numbers are numbers here, not the strings `pg` returns for `numeric`
 * columns. The service does that conversion once so no consumer has to
 * remember. Dates are ISO-8601 strings, per the note in `auth.ts`.
 */

export interface ProvinceLookup {
  id: string;
  code: string;
  abbreviation: string;
  name: string;
  slug: string;
}

export interface MunicipalityTypeLookup {
  id: string;
  code: string;
  name: string;
  shortLabel: string;
  /** Municipal Structures Act classification: A, B or C. */
  categoryLetter: string;
}

export interface ScoreBandLookup {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** Inclusive lower bound on the 0 to 10 SCI scale. */
  minScore: number;
  /** Inclusive upper bound on the 0 to 10 SCI scale. */
  maxScore: number;
  colourToken: string;
}

/** A period is a date range and nothing more; its label is the two dates. */
export interface ReportingPeriodLookup {
  id: string;
  /** `2024-07-01 to 2025-06-30`, which is what a `year` parameter takes. */
  label: string;
  /** Date only, `YYYY-MM-DD`, both inclusive. */
  periodStart: string;
  periodEnd: string;
  /** The period the UI should preselect. Exactly one row can carry this. */
  isCurrent: boolean;
}

export interface PillarLookup {
  id: string;
  code: string;
  name: string;
  description: string | null;
  iconKey: string | null;
  colourToken: string | null;
}

/**
 * The catalogue entry, not the full definition. `description`,
 * `methodologyNote` and `sourceReference` are left out. They are long, only
 * the evidence tab reads them, and a hundred of them would swamp everything
 * else in this response.
 */
export interface MetricDefinitionLookup {
  id: string;
  code: string;
  name: string;
  shortName: string | null;
  metricType: string;
  theme: string | null;
  unit: string;
  direction: string;
  decimalPlaces: number;
  iconKey: string | null;
}

/**
 * One place the index can score: the country, a province or a municipality.
 *
 * Reference data like the rest of this response. The publication library
 * filters on `slug`, and the admin form that files a document under a place
 * offers `displayName`, so both need the same list and neither should build
 * its own.
 */
export interface IndexScopeLookup {
  id: string;
  /** What `?scope=` and a publication's `scope` field carry. */
  slug: string;
  displayName: string;
  /** `national`, `provincial` or `municipal`. */
  scopeType: string;
}

export interface LookupsResponse {
  provinces: ProvinceLookup[];
  municipalityTypes: MunicipalityTypeLookup[];
  scoreBands: ScoreBandLookup[];
  /** Published periods only, newest first. Drafts are not public. */
  reportingPeriods: ReportingPeriodLookup[];
  pillars: PillarLookup[];
  metricDefinitions: MetricDefinitionLookup[];
  /** The country, then the provinces, then the municipalities, each by name. */
  indexScopes: IndexScopeLookup[];
}
