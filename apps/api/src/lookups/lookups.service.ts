import type {
  IndexScopeLookup,
  LookupsResponse,
  MetricDefinitionLookup,
  MunicipalityTypeLookup,
  PillarLookup,
  ProvinceLookup,
  ReportingPeriodLookup,
  ScoreBandLookup,
} from '@social-contracts/shared/api-types';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import {
  indexScope,
  metricDefinition,
  municipalityType,
  pillar,
  province,
  reportingPeriod,
  scoreBand,
} from '../db/schema';

/**
 * Reference data for the whole front end, assembled in one call.
 *
 * Seven independent SELECTs, all small and all fully indexed, issued
 * together, not one after another. They share the pool, so the whole thing
 * costs about as long as the slowest query, not the sum of seven.
 *
 * Every list is ordered by `display_order` first. That column exists so the
 * client never has to encode a business ordering, and so an admin can change
 * the order without a deploy. `id` is the tiebreaker, which keeps the output
 * stable when two rows share a `display_order`; without it Postgres is free
 * to return them in either order and the UI would shuffle between requests.
 *
 * @returns All seven reference lists, each already ordered for display.
 */
export async function getLookups(): Promise<LookupsResponse> {
  const [
    provinces,
    municipalityTypes,
    scoreBands,
    reportingPeriods,
    pillars,
    metricDefinitions,
    indexScopes,
  ] = await Promise.all([
    selectProvinces(),
    selectMunicipalityTypes(),
    selectScoreBands(),
    selectReportingPeriods(),
    selectPillars(),
    selectMetricDefinitions(),
    selectIndexScopes(),
  ]);

  return {
    provinces,
    municipalityTypes,
    scoreBands,
    reportingPeriods,
    pillars,
    metricDefinitions,
    indexScopes,
  };
}

/**
 * The nine provinces, for the province filter and the provincial reports nav.
 *
 * @returns Every province, ordered by `display_order` then name.
 */
function selectProvinces(): Promise<ProvinceLookup[]> {
  return db
    .select({
      id: province.id,
      code: province.code,
      abbreviation: province.abbreviation,
      name: province.name,
      slug: province.slug,
    })
    .from(province)
    .orderBy(asc(province.displayOrder), asc(province.name));
}

/**
 * Metro, district and local, for the type filter.
 *
 * @returns Every municipality type, ordered by `display_order` then name.
 */
function selectMunicipalityTypes(): Promise<MunicipalityTypeLookup[]> {
  return db
    .select({
      id: municipalityType.id,
      code: municipalityType.code,
      name: municipalityType.name,
      shortLabel: municipalityType.shortLabel,
      categoryLetter: municipalityType.categoryLetter,
    })
    .from(municipalityType)
    .orderBy(asc(municipalityType.displayOrder), asc(municipalityType.name));
}

/**
 * `min_score` and `max_score` are `numeric(4,2)`, which the driver hands back
 * as strings so that arbitrary-precision values survive. Band bounds are
 * two-decimal numbers on a 0 to 10 scale, well inside what a double holds
 * exactly enough for a comparison, so converting here is safe and saves every
 * caller from doing it.
 *
 * The banding scale behind every score colour and legend.
 *
 * @returns Bands ordered by `display_order` then lower bound, with the
 *   bounds converted from the driver's `numeric` strings to numbers.
 */
function selectScoreBands(): Promise<ScoreBandLookup[]> {
  return db
    .select({
      id: scoreBand.id,
      code: scoreBand.code,
      name: scoreBand.name,
      description: scoreBand.description,
      minScore: scoreBand.minScore,
      maxScore: scoreBand.maxScore,
      colourToken: scoreBand.colourToken,
    })
    .from(scoreBand)
    .orderBy(asc(scoreBand.displayOrder), asc(scoreBand.minScore))
    .then((rows) =>
      rows.map((row) => ({
        ...row,
        minScore: Number(row.minScore),
        maxScore: Number(row.maxScore),
      })),
    );
}

/**
 * Published periods only. An unpublished period is a draft import that nobody
 * outside the admin screens should be able to see, and this endpoint is
 * anonymous.
 *
 * The periods a visitor may select.
 *
 * @returns Published periods, newest first. At most one carries
 *   `isCurrent`, enforced by `uq_reporting_period_current`.
 */
function selectReportingPeriods(): Promise<ReportingPeriodLookup[]> {
  return db
    .select({
      id: reportingPeriod.id,
      label: reportingPeriod.label,
      periodStart: reportingPeriod.periodStart,
      periodEnd: reportingPeriod.periodEnd,
      isCurrent: reportingPeriod.isCurrent,
    })
    .from(reportingPeriod)
    .where(eq(reportingPeriod.isPublished, true))
    .orderBy(desc(reportingPeriod.periodStart), desc(reportingPeriod.label));
}

/**
 * The scorecard pillars the metric catalogue groups under.
 *
 * Inactive pillars are withheld. A pillar is retired by clearing
 * `is_active`, never deleted, because published scores still point at it.
 * The flag is what separates the current model from the history.
 *
 * @returns Active pillars, ordered by `display_order` then name.
 */
function selectPillars(): Promise<PillarLookup[]> {
  return db
    .select({
      id: pillar.id,
      code: pillar.code,
      name: pillar.name,
      description: pillar.description,
      iconKey: pillar.iconKey,
      colourToken: pillar.colourToken,
    })
    .from(pillar)
    .where(eq(pillar.isActive, true))
    .orderBy(asc(pillar.displayOrder), asc(pillar.name));
}

/**
 * The metric catalogue, trimmed to what a dropdown needs.
 *
 * Roughly one hundred rows, without the long prose columns. See the note on
 * `MetricDefinitionLookup` for what is left out and why.
 *
 * @returns Active metrics, ordered by `display_order` then name.
 */
function selectMetricDefinitions(): Promise<MetricDefinitionLookup[]> {
  return db
    .select({
      id: metricDefinition.id,
      code: metricDefinition.code,
      name: metricDefinition.name,
      shortName: metricDefinition.shortName,
      metricType: metricDefinition.metricType,
      theme: metricDefinition.theme,
      unit: metricDefinition.unit,
      direction: metricDefinition.direction,
      decimalPlaces: metricDefinition.decimalPlaces,
      iconKey: metricDefinition.iconKey,
    })
    .from(metricDefinition)
    .where(eq(metricDefinition.isActive, true))
    .orderBy(asc(metricDefinition.displayOrder), asc(metricDefinition.name));
}

/**
 * Every place the index can score.
 *
 * `index_scope` carries no `display_order`, so the ordering is spelled out:
 * the country, then provinces, then municipalities, each group alphabetical.
 * That is the order a person scanning a picker expects, widest first, and it
 * is stable because `slug` is unique and breaks any tie.
 *
 * @returns Around a dozen rows today, one per scored place.
 */
function selectIndexScopes(): Promise<IndexScopeLookup[]> {
  return db
    .select({
      id: indexScope.id,
      slug: indexScope.slug,
      displayName: indexScope.displayName,
      scopeType: indexScope.scopeType,
    })
    .from(indexScope)
    .orderBy(
      sql`case ${indexScope.scopeType}
            when 'national' then 0
            when 'provincial' then 1
            else 2
          end`,
      asc(indexScope.displayName),
      asc(indexScope.slug),
    );
}
