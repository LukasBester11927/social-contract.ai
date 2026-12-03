import type {
  MunicipalityCard,
  MunicipalityListResponse,
  MunicipalityOption,
  MunicipalityOptionsResponse,
  Insight,
  MunicipalityStatsResponse,
  PeerMunicipality,
  PillarMetric,
  PillarScore,
  ProfileMunicipalitiesResponse,
  ScoreTrendPoint,
  ServiceMetric,
  StatsAccess,
  StatsGrowth,
  TrendGranularity,
} from '@social-contracts/shared/api-types';
import { PREVIEW_PILLAR_CODES } from '@social-contracts/shared/api-types';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber } from '../db/numeric';
import {
  indexScope,
  municipality,
  municipalityType,
  province,
  reportingPeriod,
  sciScore,
  scopeInsight,
  scoreBand,
  metricDefinition,
  metricValue,
  pillar,
  sciPillarScore,
} from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import {
  isYearLong,
  monthWindow,
  withinWindow,
  type MonthWindow,
} from '../periods/period-range';
import {
  listMunicipalityPeriods,
  resolveMunicipalityReadPeriod,
  resolvePeriod,
} from '../periods/periods.service';
import { comparisonPeriod, growthBasisFor, type ScoredPeriod } from './growth';
import { rankedScores, type RankedScores } from './ranks';
import { newestScore, scoreInPeriod } from './score-join';
import { readingAssessment, readingScore } from './reading-score';
import { composeTrend, type TrendScoreRow } from './trend';
import { bandFor, loadBands, type ScoreBandRange } from './score-bands';
import {
  assessmentFor,
  dataCompletenessFrom,
  overallScoreFrom,
  pillarScoreFrom,
  toScoreScale,
  weightedContributionFrom,
} from './sci-formulas';
import type {
  MunicipalityListInput,
  MunicipalityStatsQueryInput,
} from './municipalities.schemas';

/**
 * The join every card query shares.
 *
 * `province` and `municipality_type` are inner joins because both columns are
 * NOT NULL, so they can never drop a row.
 *
 * `index_scope`, `sci_score` and `score_band` are left joins on purpose. A
 * municipality with no published score for the selected period still belongs
 * in the list, with a null score. Making these inner joins would silently
 * hide every unassessed municipality, and right now that is all of them.
 *
 * The `sci_score` join carries the period and the published flag in the ON
 * clause, not the WHERE clause. In a left join that distinction is not
 * cosmetic: in WHERE it would discard the unscored rows the left join just
 * preserved, turning it back into an inner join.
 *
 * The card projection and its joins, without filters, ordering or paging.
 *
 * Returned as a dynamic query so the caller can add those without Drizzle's
 * builder complaining about clause order.
 *
 * `ranked` is left joined for the same reason: it holds only the scored
 * municipalities, so an unassessed one keeps its row and gets null ranks.
 *
 * @param scoreOn Which score each card carries: {@link scoreInPeriod} or
 *   {@link newestScore}.
 * @param ranked The rank subquery for the same period, from
 *   {@link rankedScores}.
 * @returns A dynamic select ready for `.where()`, `.orderBy()` and paging.
 */
function baseQuery(scoreOn: SQL, ranked: RankedScores) {
  return db
    .select({
      id: municipality.id,
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      seatTown: municipality.seatTown,
      typeCode: municipalityType.code,
      typeShortLabel: municipalityType.shortLabel,
      provinceCode: province.code,
      provinceAbbreviation: province.abbreviation,
      provinceName: province.name,
      score: sciScore.overallScore,
      classification: sciScore.classification,
      nationalRank: ranked.national,
      provincialRank: ranked.provincial,
      scoreChange: sciScore.scoreChange,
      previousScore: sciScore.previousOverallScore,
      bandCode: scoreBand.code,
      bandName: scoreBand.name,
      bandColourToken: scoreBand.colourToken,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .innerJoin(
      municipalityType,
      eq(municipalityType.id, municipality.municipalityTypeId),
    )
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .leftJoin(sciScore, scoreOn)
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    .leftJoin(ranked, eq(ranked.municipalityId, municipality.id))
    .$dynamic();
}

/**
 * Narrowing the server applies on top of whatever the caller asked for.
 *
 * Separate from {@link MunicipalityListInput} on purpose, and this is the
 * load-bearing part: that type is `z.infer` of a schema parsed straight from
 * a query string, so a field on it is a field anybody can set. A restriction
 * that a caller could name is not a restriction. Everything here is decided
 * by the route from `req.auth` and can never arrive from outside.
 */
interface ListOptions {
  /**
   * The municipality ids this caller may see, or null (and undefined, the
   * public register's case) for no restriction at all.
   *
   * Null rather than a full list of ids, so the common case adds no clause
   * and no `IN` over 257 uuids. An empty array is the opposite and means
   * exactly nothing is visible: see {@link filters}.
   */
  municipalityIds?: string[] | null;
  /**
   * Give each card its own municipality's newest score rather than every card
   * the score of one shared period. Ignored when the caller names a `year`.
   *
   * For the dashboard picker, the sidenav and Explore, whose cards link to a
   * dashboard or a profile that opens on that municipality's newest period.
   * Scored in the register's current period instead, a municipality whose
   * uploads all name their own dates showed as unscored on the card beside a
   * page that had a score.
   */
  newestPerMunicipality?: boolean;
}

/**
 * Every caller-supplied filter, combined into one AND.
 *
 * `is_published` goes in unconditionally. It is the visibility rule for the
 * endpoint, not a filter the caller gets to switch off, and neither is the
 * access restriction below it.
 *
 * @param input Validated query parameters.
 * @param restrictTo The municipality ids the caller may see, or null when
 *   they may see all of them. See {@link ListOptions}.
 * @returns A single condition suitable for `.where()`.
 */
function filters(input: MunicipalityListInput, restrictTo: string[] | null): SQL {
  const clauses: SQL[] = [eq(municipality.isPublished, true)];

  if (restrictTo !== null) {
    // `inArray` with an empty list is `false` in Drizzle, which is exactly
    // right: an account assigned nothing sees nothing. Spelling it out
    // anyway, because that behaviour is the whole of the gate and a change to
    // it would fail open rather than loudly.
    clauses.push(
      restrictTo.length > 0
        ? inArray(municipality.id, restrictTo)
        : (sql`false` as SQL),
    );
  }

  if (input.search) {
    // ILIKE with leading and trailing wildcards is what idx_municipality_name_trgm
    // exists for. Demarcation code is included so pasting CPT finds Cape Town.
    const term = `%${input.search}%`;
    clauses.push(
      or(
        ilike(municipality.name, term),
        ilike(municipality.demarcationCode, term),
      ) as SQL,
    );
  }

  if (input.type) {
    clauses.push(inArray(municipalityType.code, input.type));
  }

  if (input.province) {
    // Accepts either form, because the Figma URLs use the two-letter
    // abbreviation (WC) while `lookups` also publishes the ISO code (ZA-WC).
    clauses.push(
      or(
        inArray(province.abbreviation, input.province),
        inArray(province.code, input.province),
      ) as SQL,
    );
  }

  if (input.band) {
    clauses.push(inArray(scoreBand.code, input.band));
  }

  if (input.codes) {
    clauses.push(inArray(municipality.demarcationCode, input.codes));
  }

  return and(...clauses) as SQL;
}

/**
 * Sort order, always with a deterministic tiebreaker.
 *
 * Without the trailing `name` the database is free to return rows in any
 * order within a tie, which means page 2 can repeat a row from page 1 and
 * drop another entirely. Classic unstable pagination, and invisible until
 * somebody scrolls.
 *
 * `NULLS LAST` on the score sorts is deliberate: unscored municipalities
 * belong at the bottom of a ranking, not at the top, and Postgres defaults to
 * NULLS FIRST on DESC.
 *
 * The ORDER BY for a given sort option, always with a deterministic
 * tiebreaker.
 *
 * @param sort The validated sort option.
 * @param ranked The rank subquery `rank` sorts on.
 * @returns Order expressions, in precedence order.
 */
function ordering(sort: MunicipalityListInput['sort'], ranked: RankedScores): SQL[] {
  const byName = asc(municipality.name);

  switch (sort) {
    case 'name_desc':
      return [desc(municipality.name)];
    case 'score_desc':
      return [sql`${sciScore.overallScore} DESC NULLS LAST`, byName];
    case 'score_asc':
      return [sql`${sciScore.overallScore} ASC NULLS LAST`, byName];
    case 'rank':
      return [sql`${ranked.national} ASC NULLS LAST`, byName];
    case 'name_asc':
    default:
      return [byName];
  }
}

/** One row of {@link baseQuery}, which is the only thing {@link toCard} reads. */
type CardRow = Awaited<ReturnType<typeof baseQuery>>[number];

/**
 * A card row as the API sends it.
 *
 * Shared by the paged list and the dashboard picker so the two cannot drift.
 * The numeric columns go through `toNumber` here rather than at either call
 * site: `score` arrives as the string `"7.50"`, and a card that passed it
 * through would sort and compare character by character.
 */
function toCard(row: CardRow): MunicipalityCard {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    slug: row.slug,
    seatTown: row.seatTown,
    type: { code: row.typeCode, shortLabel: row.typeShortLabel },
    province: {
      code: row.provinceCode,
      abbreviation: row.provinceAbbreviation,
      name: row.provinceName,
    },
    score: toNumber(row.score),
    classification: row.classification,
    nationalRank: row.nationalRank,
    provincialRank: row.provincialRank,
    scoreChange: toNumber(row.scoreChange),
    previousScore: toNumber(row.previousScore),
    band: row.bandCode
      ? {
          code: row.bandCode,
          name: row.bandName as string,
          colourToken: row.bandColourToken as string,
        }
      : null,
  };
}

/**
 * One page of municipality cards, with the scores for a single period.
 *
 * The page and the total are two separate queries. A window function
 * would return both together, but it would also have to be carried through
 * every sort branch, and the count is cheap: it touches the same indexes and
 * returns one row.
 *
 * @param input Validated query parameters. Defaults are already applied.
 * @param options Server-side narrowing, which no caller of the public route
 *   supplies. See {@link ListOptions}.
 * @returns The requested page, its pagination metadata, and the period the
 *   scores were read from. `period` is null before the first import, in
 *   which case every card carries a null score, and null too under
 *   `newestPerMunicipality`, where no one period applies. Ranks are null
 *   then as well: a rank compares municipalities in one period.
 * @throws NotFoundError When `input.year` names a period that is not
 *   published.
 */
export async function listMunicipalities(
  input: MunicipalityListInput,
  options: ListOptions = {},
): Promise<MunicipalityListResponse> {
  const ownNewest = Boolean(options.newestPerMunicipality) && !input.year;
  const period = ownNewest ? null : await resolvePeriod(input.year);
  const scoreOn = ownNewest ? newestScore() : scoreInPeriod(period?.id ?? null);
  const where = filters(input, options.municipalityIds ?? null);
  const ranked = rankedScores(period?.id ?? null);
  const offset = (input.page - 1) * input.pageSize;

  // The count repeats the joins because the filters reference the joined
  // tables. It cannot be derived from the page: the page is a window.
  const countQuery = db
    .select({ total: count() })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .innerJoin(
      municipalityType,
      eq(municipalityType.id, municipality.municipalityTypeId),
    )
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .leftJoin(sciScore, scoreOn)
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    .where(where);

  const pageQuery = baseQuery(scoreOn, ranked)
    .where(where)
    .orderBy(...ordering(input.sort, ranked))
    .limit(input.pageSize)
    .offset(offset);

  const [rows, [totals]] = await Promise.all([pageQuery, countQuery]);

  const totalItems = totals?.total ?? 0;

  return {
    items: rows.map(toCard),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
    period,
  };
}

/**
 * The municipality dashboards a signed-in account can open.
 *
 * Every published municipality, for every account. There is no per-user
 * filter yet, and that is deliberate rather than pending. `entitlement` can
 * already carry an `index_scope_id`, and `publications.service.ts` reads the
 * publication half of the same table, so the join is a few lines. What is
 * missing is the decision behind it: whether access is perpetual or bounded
 * by `product.access_days`, and whether buying a province carries the
 * municipalities inside it. A filter written before those are settled would
 * lock people out of data nobody has decided to charge for, which is the
 * expensive direction to guess in.
 *
 * When they are settled this grows a `userId` argument and a join on
 * `entitlement.index_scope_id`. The response shape does not move, so the
 * switcher shortens rather than changes.
 *
 * Unpaged, as `/options` and the map pins are. This fills the dashboard's
 * municipality switcher, and a switcher that stops at row 50 hides four
 * fifths of the country.
 *
 * Cards rather than a leaner shape: the switcher shows a score badge beside
 * each name, so it needs the score and its band anyway, and reusing
 * {@link MunicipalityCard} keeps one card definition instead of two that
 * almost agree.
 *
 * @param year A reporting period label, or undefined for the latest
 *   published.
 * @returns Alphabetical by name, with the period the scores came from.
 *   `period` is null, and every score with it, before the first import.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function listDashboardMunicipalities(
  year: string | undefined,
): Promise<ProfileMunicipalitiesResponse> {
  const period = await resolvePeriod(year);
  const ranked = rankedScores(period?.id ?? null);

  const rows = await baseQuery(scoreInPeriod(period?.id ?? null), ranked)
    .where(eq(municipality.isPublished, true))
    .orderBy(asc(municipality.name));

  return { items: rows.map(toCard), period };
}

/**
 * Every published municipality, as name and code only.
 *
 * No paging and no filters. This fills a dropdown, and a dropdown that stops
 * at row 100 quietly hides two thirds of the country; the same reasoning the
 * map pins are built on. Nothing here joins a score, so the query is the
 * register and its provinces and nothing else.
 *
 * @returns Alphabetical by name, which is the order a person scanning a list
 *   of 257 municipalities expects. Empty before the register is imported.
 */
export async function listMunicipalityOptions(): Promise<MunicipalityOptionsResponse> {
  const rows = await db
    .select({
      code: municipality.demarcationCode,
      name: municipality.name,
      provinceAbbreviation: province.abbreviation,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .where(eq(municipality.isPublished, true))
    .orderBy(asc(municipality.name));

  const items: MunicipalityOption[] = rows;

  return { items };
}

/**
 * The demarcation code behind a public profile's slug.
 *
 * Explore links to a municipality by slug, because that is the URL people
 * read and share, while every per-municipality read is keyed by code.
 *
 * @throws NotFoundError when no published municipality has this slug. An
 *   unpublished one is the same 404, for the reason `getMunicipalityStats`
 *   gives: telling the two apart would leak what is being drafted.
 */
export async function findPublishedCodeBySlug(slug: string): Promise<string> {
  const [row] = await db
    .select({ code: municipality.demarcationCode })
    .from(municipality)
    .where(and(eq(municipality.slug, slug), eq(municipality.isPublished, true)))
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No published municipality at ${slug}`);
  }

  return row.code;
}

/**
 * How many similar-sized municipalities to show. Five fills the row in the
 * design without the list turning into a second leaderboard.
 */
const PEER_COUNT = 5;

/**
 * The municipality's own `index_scope` row, which every score, reading and
 * insight on its dashboard hangs off.
 *
 * @returns Null when nothing has created the scope yet, which is the seed's
 *   job or `createMunicipality`'s and is normal before either has run.
 */
async function resolveMunicipalScope(municipalityId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: indexScope.id })
    .from(indexScope)
    .where(
      and(
        eq(indexScope.scopeType, 'municipal'),
        eq(indexScope.municipalityId, municipalityId),
      ),
    )
    .limit(1);

  return row?.id ?? null;
}

/** The score chart series, and whether it is months or years. */
interface Trend {
  points: ScoreTrendPoint[];
  granularity: TrendGranularity;
}

/**
 * Current, published municipal headlines in published periods, for the chart.
 *
 * @param where Narrows the rows further: to one scope for the municipality's
 *   own line, or to a range of dates for the averages.
 * @returns In order of period start.
 */
async function loadTrendScores(where: SQL): Promise<TrendScoreRow[]> {
  const rows = await db
    .select({
      municipalityId: municipality.id,
      provinceId: municipality.provinceId,
      periodId: reportingPeriod.id,
      periodLabel: reportingPeriod.label,
      periodStart: reportingPeriod.periodStart,
      periodEnd: reportingPeriod.periodEnd,
      score: sciScore.overallScore,
    })
    .from(sciScore)
    .innerJoin(reportingPeriod, eq(reportingPeriod.id, sciScore.reportingPeriodId))
    .innerJoin(
      indexScope,
      and(
        eq(indexScope.id, sciScore.indexScopeId),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .innerJoin(municipality, eq(municipality.id, indexScope.municipalityId))
    .where(
      and(
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
        eq(reportingPeriod.isPublished, true),
        where,
      ),
    )
    .orderBy(asc(reportingPeriod.periodStart));

  return rows.map((row) => ({ ...row, score: Number(row.score) }));
}

/**
 * The score chart series: this municipality, its province and the country.
 *
 * Whether the chart is months or years is decided by the period the page is
 * showing, from its dates: the dashboard's period selector, or the newest
 * period when nothing is selected. A year or more and the chart plots the
 * periods that are a year or more; anything shorter and it plots the shorter
 * ones. Choosing a financial year in the selector therefore turns a monthly
 * chart back into a yearly one, which is the only way to see a
 * municipality's yearly history once it has started uploading months.
 *
 * The two lengths are never mixed. Ordered by start date, a financial year
 * would sit among the months inside it and plot as a point in the middle of
 * them, saying something the data does not.
 *
 * Two queries: the municipality's own line first, then every published
 * municipality's headline over the dates that line covers, which
 * `composeTrend` averages per span of months. The second is skipped when the
 * first finds nothing, since the chart then has no span to draw.
 *
 * @param provinceId The municipality's province, for the provincial average.
 * @param focus The dates of the period the page reports on.
 * @param months The dashboard's window, when it has chosen some: only the
 *   periods inside them are drawn, for the averages as for the municipality.
 * @returns See `composeTrend`. Points are empty when the municipality has
 *   no published score of the chart's granularity inside the window.
 */
async function loadTrend(
  scopeId: string,
  provinceId: string,
  focus: { start: string; end: string },
  months: MonthWindow | null,
): Promise<Trend> {
  const granularity: TrendGranularity = isYearLong(focus.start, focus.end)
    ? 'annual'
    : 'monthly';

  const drawn = (row: TrendScoreRow) =>
    isYearLong(row.periodStart, row.periodEnd) === (granularity === 'annual') &&
    (!months || withinWindow({ start: row.periodStart, end: row.periodEnd }, months));

  const own = (await loadTrendScores(eq(indexScope.id, scopeId))).filter(drawn);

  if (own.length === 0) {
    return { points: [], granularity };
  }

  // Deliberately loose: from the 1st of the first month to the last end, by
  // start date. `composeTrend` decides by months what is inside the span.
  const from = `${own[0].periodStart.slice(0, 7)}-01`;
  const to = own.reduce((max, row) => (row.periodEnd > max ? row.periodEnd : max), '');

  const register = (
    await loadTrendScores(
      and(
        eq(municipality.isPublished, true),
        gte(reportingPeriod.periodStart, from),
        lte(reportingPeriod.periodStart, to),
      ) as SQL,
    )
  ).filter(drawn);

  return { points: composeTrend(own, register, provinceId), granularity };
}

/**
 * Every SCI metric this scope has a reading for, grouped by pillar.
 *
 * Grouped here rather than by a query per pillar: eight pillars would be
 * eight round trips for what one pass over an index on
 * (index_scope_id, reporting_period_id) already returns.
 *
 * `metric_definition.pillar_id` is what decides which pillar a metric belongs
 * to, not `scorecard_model_metric`. The readings and the pillar arrive
 * together in the SCI workbook and there is no model to pick first; a metric
 * still carrying no pillar is left out rather than bundled under one, which
 * is every reading the two older workbook formats wrote.
 *
 * `context_indicator` rows are excluded because they are the service delivery
 * tiles, which have their own section further down the page and contribute
 * nothing to a pillar score.
 *
 * @returns The metrics for each pillar id, in workbook order. A pillar with no
 *   readings has no entry at all rather than an empty one.
 */
async function loadPillarMetrics(
  scopeId: string,
  periodId: string,
): Promise<Map<string, PillarMetric[]>> {
  const rows = await db
    .select({
      pillarId: metricDefinition.pillarId,
      code: metricDefinition.code,
      name: metricDefinition.name,
      shortName: metricDefinition.shortName,
      unit: metricDefinition.unit,
      unitLabel: metricDefinition.unitLabel,
      decimalPlaces: metricDefinition.decimalPlaces,
      score: metricValue.score,
      scoringRule: metricValue.scoringRule,
      rawValue: metricValue.rawValue,
      rawValueText: metricValue.rawValueText,
      assessment: metricValue.assessment,
      weightWithinPillar: metricValue.weightWithinPillar,
      effectiveWeight: metricValue.effectiveWeight,
      dataStatus: metricValue.dataStatus,
      isCogtaPriority: metricValue.isCogtaPriority,
      scoreNote: metricValue.scoreNote,
      sourceReference: metricValue.sourceReference,
      evidenceReference: metricValue.evidenceReference,
    })
    .from(metricValue)
    .innerJoin(
      metricDefinition,
      eq(metricDefinition.id, metricValue.metricDefinitionId),
    )
    .where(
      and(
        eq(metricValue.indexScopeId, scopeId),
        eq(metricValue.reportingPeriodId, periodId),
        isNull(metricValue.supersededAt),
        eq(metricDefinition.isActive, true),
        eq(metricDefinition.metricType, 'sci_metric'),
        isNotNull(metricDefinition.pillarId),
      ),
    )
    .orderBy(asc(metricDefinition.displayOrder), asc(metricDefinition.name));

  const byPillar = new Map<string, PillarMetric[]>();

  for (const row of rows) {
    // Narrowing only: the query already refuses a null pillar.
    const pillarId = row.pillarId as string;
    const metrics = byPillar.get(pillarId) ?? [];
    const score = readingScore(row);

    metrics.push({
      code: row.code,
      name: row.name,
      shortName: row.shortName,
      unit: row.unit,
      unitLabel: row.unitLabel,
      decimalPlaces: row.decimalPlaces,
      score,
      rawValue: toNumber(row.rawValue),
      rawValueText: row.rawValueText,
      assessment: readingAssessment(row, score),
      weightWithinPillar: toNumber(row.weightWithinPillar),
      effectiveWeight: toNumber(row.effectiveWeight),
      dataStatus: row.dataStatus,
      isCogtaPriority: row.isCogtaPriority,
      scoreNote: row.scoreNote,
      sourceReference: row.sourceReference,
      evidenceReference: row.evidenceReference,
    });

    byPillar.set(pillarId, metrics);
  }

  return byPillar;
}

/**
 * The pillar breakdown behind the overall score, each with its metrics.
 *
 * The score is worked out here, from the readings, using the workbook's own
 * weighted mean in `sci-formulas.ts`. `sci_pillar_score.score` is the
 * import-time snapshot and is the fallback rather than the answer: a reading
 * corrected in the database has to move the pillar above it, or the page shows
 * a pillar whose own metrics do not add up to it and nobody can say which is
 * wrong.
 *
 * The fallback is not a rare path. Neither of the two older workbook formats
 * states a metric weight, so every seeded scope has pillar scores with no
 * arithmetic underneath them, and computing those would give null and empty
 * the dashboard. `source` on each entry says which way it went.
 *
 * The band follows the score. A calculated pillar is banded here, by the rule
 * the importer uses, because the stored `score_band_id` belongs to the stored
 * score: correct a reading that lifts a pillar from 8.40 to 8.60 and the
 * joined band would still colour an Exceptional score Strong. A stored pillar
 * keeps its joined band, which is left joined because `score_band_id` is
 * nullable: a pillar score can be recorded before the banding rules are
 * applied to it.
 *
 * @param bandsRequest Taken as the pending query, so the caller can band the
 *   headline from the same read without waiting for it before this starts.
 * @returns One entry per pillar with a score, ordered as the import set them.
 *   Empty when this scope has no pillar scores for the period.
 */
async function loadPillars(
  scopeId: string,
  periodId: string,
  bandsRequest: Promise<ScoreBandRange[]>,
): Promise<PillarWithExact[]> {
  const [rows, metricsByPillar, bands] = await Promise.all([
    db
      .select({
        pillarId: pillar.id,
        pillarCode: pillar.code,
        pillarName: pillar.name,
        pillarIcon: pillar.iconKey,
        score: sciPillarScore.score,
        weightApplied: sciPillarScore.weightApplied,
        weightedScore: sciPillarScore.weightedScore,
        dataCompleteness: sciPillarScore.dataCompleteness,
        judgement: sciPillarScore.judgement,
        keyUpdate: sciPillarScore.keyUpdate,
        bandCode: scoreBand.code,
        bandName: scoreBand.name,
        bandColourToken: scoreBand.colourToken,
      })
      .from(sciPillarScore)
      .innerJoin(pillar, eq(pillar.id, sciPillarScore.pillarId))
      .leftJoin(scoreBand, eq(scoreBand.id, sciPillarScore.scoreBandId))
      .where(
        and(
          eq(sciPillarScore.indexScopeId, scopeId),
          eq(sciPillarScore.reportingPeriodId, periodId),
          isNull(sciPillarScore.supersededAt),
        ),
      )
      .orderBy(asc(sciPillarScore.displayOrder), asc(pillar.name)),
    loadPillarMetrics(scopeId, periodId),
    bandsRequest,
  ]);

  return rows.map((row) => {
    const metrics = metricsByPillar.get(row.pillarId) ?? [];
    const calculated = pillarScoreFrom(metrics);

    // Unrounded while it is still being multiplied by the weight, so the eight
    // contributions add up to the headline the spreadsheet prints.
    const exactScore = calculated ?? toNumber(row.score);
    const weightApplied = toNumber(row.weightApplied);
    // Falls back along with the score. Metrics left unscored for want of a
    // formula still carry weights, so the arithmetic would call the pillar 0%
    // assessed beside a score it did not compute.
    const completeness =
      calculated === null
        ? toNumber(row.dataCompleteness)
        : dataCompletenessFrom(metrics);
    const storedBand = row.bandCode
      ? {
          code: row.bandCode,
          name: row.bandName as string,
          colourToken: row.bandColourToken as string,
        }
      : null;

    return {
      pillar: {
        id: row.pillarId,
        code: row.pillarCode,
        name: row.pillarName,
        iconKey: row.pillarIcon,
      },
      score: exactScore === null ? Number(row.score) : toScoreScale(exactScore),
      assessment: assessmentFor(exactScore),
      source: calculated === null ? ('stored' as const) : ('calculated' as const),
      weightApplied,
      weightedScore:
        exactScore === null || weightApplied === null
          ? toNumber(row.weightedScore)
          : toScoreScale(exactScore * weightApplied),
      weightedContribution: toScoreScale2(
        weightedContributionFrom({ score: exactScore, weight: weightApplied }),
      ),
      dataCompleteness: completeness,
      judgement: row.judgement,
      keyUpdate: row.keyUpdate,
      band:
        calculated === null
          ? storedBand
          : toBand(bandFor(toScoreScale(calculated), bands)),
      metrics,
      // Kept unrounded and off the wire: the headline sums these, and rounding
      // each one first lands it a few hundredths from the spreadsheet.
      exactScore,
    };
  });
}

/** A band as the response carries it, without the bounds it was found by. */
function toBand(band: ScoreBandRange | null): PillarScore['band'] {
  return band
    ? { code: band.code, name: band.name, colourToken: band.colourToken }
    : null;
}

/** {@link toScoreScale}, preserving null. */
function toScoreScale2(value: number | null): number | null {
  return value === null ? null : toScoreScale(value);
}

/**
 * A pillar as the response carries it, plus the unrounded score behind it.
 *
 * `exactScore` never reaches the client. It exists so the headline can sum
 * eight full-precision contributions the way `SUM(D15:D22)` does, instead of
 * eight numbers already rounded to two decimals for display.
 */
type PillarWithExact = PillarScore & { exactScore: number | null };

/** Drop the working column, leaving the pillar the response promises. */
function toPillarScore({
  exactScore: _exactScore,
  ...pillar
}: PillarWithExact): PillarScore {
  return pillar;
}

/**
 * A pillar as a `preview` response may carry it: the score and its band, and
 * none of the working behind them.
 *
 * The metrics are emptied rather than trimmed. Each one names a reading and
 * its source, which is the evidence the portal sells, and a visitor who could
 * read a pillar's metrics would not need to sign in to see why it scored what
 * it did. `judgement` and `keyUpdate` are an analyst's prose and go with them.
 */
function toPreviewPillar(entry: PillarWithExact): PillarScore {
  return { ...toPillarScore(entry), metrics: [], judgement: null, keyUpdate: null };
}

/**
 * The service delivery tiles: piped water, electricity, refuse removal and
 * so on.
 *
 * Chosen by `metric_type = 'context_indicator'`, not a hardcoded list of
 * metric codes. The tiles are exactly the metrics that describe conditions
 * rather than contribute to the index, which is what that column already
 * means, so the seed decides the tile set and no deploy is needed to add one.
 *
 * The service delivery tiles for one scope and period.
 *
 * @returns One entry per context indicator with a recorded value, in
 *   catalogue order. Empty when none has been imported.
 */
async function loadServiceDelivery(
  scopeId: string,
  periodId: string,
): Promise<ServiceMetric[]> {
  const rows = await db
    .select({
      code: metricDefinition.code,
      name: metricDefinition.name,
      shortName: metricDefinition.shortName,
      unit: metricDefinition.unit,
      unitLabel: metricDefinition.unitLabel,
      iconKey: metricDefinition.iconKey,
      decimalPlaces: metricDefinition.decimalPlaces,
      score: metricValue.score,
      rawValue: metricValue.rawValue,
      rawValueText: metricValue.rawValueText,
      dataStatus: metricValue.dataStatus,
    })
    .from(metricValue)
    .innerJoin(
      metricDefinition,
      eq(metricDefinition.id, metricValue.metricDefinitionId),
    )
    .where(
      and(
        eq(metricValue.indexScopeId, scopeId),
        eq(metricValue.reportingPeriodId, periodId),
        isNull(metricValue.supersededAt),
        eq(metricDefinition.metricType, 'context_indicator'),
        eq(metricDefinition.isActive, true),
      ),
    )
    .orderBy(asc(metricDefinition.displayOrder), asc(metricDefinition.name));

  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    shortName: row.shortName,
    unit: row.unit,
    unitLabel: row.unitLabel,
    iconKey: row.iconKey,
    decimalPlaces: row.decimalPlaces,
    score: toNumber(row.score),
    rawValue: toNumber(row.rawValue),
    rawValueText: row.rawValueText,
    dataStatus: row.dataStatus,
  }));
}

/**
 * Municipalities of similar size, nearest first.
 *
 * "Similar" is population distance, because that is the comparison the design
 * makes and the only size measure the register carries for every row. A
 * municipality with no recorded population gets no peers at all. Leave that
 * out and it matches everything at distance zero, which is why the NOT NULL
 * check sits on both sides.
 *
 * Municipalities of similar size, nearest first, with the score gap to each.
 *
 * @param municipalityId The municipality being viewed, excluded from its own
 *   peer list.
 * @param population Its population. Null means no comparison is possible.
 * @param ownScore This municipality's score, used to compute each gap.
 * @returns Up to {@link PEER_COUNT} scored peers. Empty when the population
 *   is unknown or nothing else is scored for the period.
 */
async function loadPeers(
  municipalityId: string,
  population: number | null,
  periodId: string,
  ownScore: number | null,
): Promise<PeerMunicipality[]> {
  if (population === null) {
    return [];
  }

  const distance = sql<number>`abs(${municipality.population} - ${population})`;

  const rows = await db
    .select({
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      provinceAbbreviation: province.abbreviation,
      population: municipality.population,
      score: sciScore.overallScore,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .innerJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .innerJoin(
      sciScore,
      and(
        eq(sciScore.indexScopeId, indexScope.id),
        eq(sciScore.reportingPeriodId, periodId),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
      ),
    )
    .where(
      and(
        eq(municipality.isPublished, true),
        ne(municipality.id, municipalityId),
        isNotNull(municipality.population),
      ),
    )
    .orderBy(distance, asc(municipality.name))
    .limit(PEER_COUNT);

  return rows.map((row) => {
    const peerScore = toNumber(row.score);
    return {
      code: row.code,
      name: row.name,
      slug: row.slug,
      provinceAbbreviation: row.provinceAbbreviation,
      population: row.population,
      score: peerScore,
      gap:
        ownScore === null || peerScore === null
          ? null
          : Number((ownScore - peerScore).toFixed(2)),
    };
  });
}

/**
 * The year-on-year move expressed as a percentage of where the score started.
 *
 * Derived from `change` rather than from `value - previousValue`. For a
 * stored headline the two can disagree: `score_change` is its own column, so
 * a workbook that restates a prior year without restating the delta leaves
 * them out of step, and the overview prints both. Percentages that contradict
 * the "+0.7" beside them are worse than no percentage at all.
 *
 * @param change The movement the response reports, on the 0 to 10 scale.
 * @param previousValue Last period's score, the base the percentage is of.
 * @returns One decimal place, so 0.70 against 6.10 reads 11.5 rather than
 *   11.475409836065573. Null when either figure is missing, and null rather
 *   than infinity when the previous score was 0: a rise from nothing is not a
 *   percentage of anything.
 */
function toChangePercent(change: number | null, previousValue: number | null) {
  if (change === null || previousValue === null || previousValue === 0) {
    return null;
  }

  return Number(((change / previousValue) * 100).toFixed(1));
}

/**
 * The overview's growth figures: the headline against the previous period or
 * against a year earlier, depending on how wide a span the dashboard shows.
 *
 * The comparison is read from every period the municipality has scored, not
 * only those inside the window. A window of one month still has a previous
 * month, it just is not on the chart.
 *
 * The previous score is the stored `overall_score`, for the reason the
 * workbook's own previous-year figure is: recomputing it would mean loading a
 * second period's readings, and a past period's readings are not what gets
 * corrected.
 *
 * @param span The dates the dashboard is showing: its window, or all of the
 *   municipality's data when it has not chosen one.
 * @param value The headline being reported, on the 0 to 10 scale.
 * @param stored The workbook's previous-year score and movement. An annual
 *   comparison over a year falls back to these when no earlier year is held
 *   here, which is every municipality imported one year at a time so far.
 * @returns An annual request with nothing a year back falls back to the
 *   previous period, and says `monthly` when it does. Nulls throughout when
 *   neither has anything to compare with.
 */
async function loadGrowth(
  scopeId: string,
  focus: { id: string; start: string; end: string },
  span: { start: string; end: string },
  value: number | null,
  stored: { previousValue: number | null; change: number | null },
): Promise<StatsGrowth> {
  const requested = growthBasisFor(span);

  const rows = await db
    .select({
      id: reportingPeriod.id,
      label: reportingPeriod.label,
      start: reportingPeriod.periodStart,
      end: reportingPeriod.periodEnd,
      score: sciScore.overallScore,
    })
    .from(sciScore)
    .innerJoin(reportingPeriod, eq(reportingPeriod.id, sciScore.reportingPeriodId))
    .where(
      and(
        eq(sciScore.indexScopeId, scopeId),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
        eq(reportingPeriod.isPublished, true),
      ),
    );
  const scored: ScoredPeriod[] = rows.map((row) => ({
    ...row,
    score: toNumber(row.score),
  }));

  const against = (basis: StatsGrowth['basis'], period: ScoredPeriod): StatsGrowth => {
    const previousValue = period.score;
    const change =
      value !== null && previousValue !== null
        ? toScoreScale(value - previousValue)
        : null;

    return {
      basis,
      comparedWith: {
        id: period.id,
        label: period.label,
        start: period.start,
        end: period.end,
      },
      previousValue,
      change,
      changePercent: toChangePercent(change, previousValue),
    };
  };

  if (requested === 'annual') {
    const yearAgo = comparisonPeriod('annual', focus, scored);
    if (yearAgo) return against('annual', yearAgo);

    if (isYearLong(focus.start, focus.end) && stored.previousValue !== null) {
      return {
        basis: 'annual',
        comparedWith: null,
        previousValue: stored.previousValue,
        change: stored.change,
        changePercent: toChangePercent(stored.change, stored.previousValue),
      };
    }
  }

  const previous = comparisonPeriod('monthly', focus, scored);
  if (previous) return against('monthly', previous);

  return {
    basis: requested,
    comparedWith: null,
    previousValue: null,
    change: null,
    changePercent: null,
  };
}

/**
 * Everything the overview tab needs, in one response.
 *
 * This runs nine SELECTs, not one. The plan's one-query rule is about HTTP
 * round trips, not SQL statements: the browser makes a single request and the
 * server does the fan-out over an already-open pool, which is orders of
 * magnitude cheaper than nine requests crossing the network.
 *
 * @param code The demarcation code, already upper-cased by the schema.
 * @param query The validated query string: one period by its label, or the
 *   dashboard's window of months.
 * @param access `preview` withholds every paid section. Today that is decided
 *   by whether the caller is signed in. When `entitlement` lands in Phase 2
 *   the route swaps that test for a real entitlement lookup and nothing in
 *   here changes.
 */
export async function getMunicipalityStats(
  code: string,
  query: MunicipalityStatsQueryInput,
  access: StatsAccess,
): Promise<MunicipalityStatsResponse> {
  const { year } = query;
  const months = query.from && query.to ? monthWindow(query.from, query.to) : null;

  const [record] = await db
    .select({
      id: municipality.id,
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      seatTown: municipality.seatTown,
      websiteUrl: municipality.websiteUrl,
      mapUrl: municipality.mapUrl,
      latitude: municipality.latitude,
      longitude: municipality.longitude,
      population: municipality.population,
      householdCount: municipality.householdCount,
      gdpRand: municipality.gdpRand,
      coreEconomicSectors: municipality.coreEconomicSectors,
      summary: municipality.summary,
      provinceId: municipality.provinceId,
      typeCode: municipalityType.code,
      typeName: municipalityType.name,
      typeShortLabel: municipalityType.shortLabel,
      provinceCode: province.code,
      provinceAbbreviation: province.abbreviation,
      provinceName: province.name,
      provinceSlug: province.slug,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .innerJoin(
      municipalityType,
      eq(municipalityType.id, municipality.municipalityTypeId),
    )
    .where(
      and(eq(municipality.demarcationCode, code), eq(municipality.isPublished, true)),
    )
    .limit(1);

  // Unpublished and non-existent are the same 404 on purpose. Distinguishing
  // them would leak which codes are being drafted.
  if (!record) {
    throw new NotFoundError(`No published municipality with code ${code}`);
  }

  const header: MunicipalityStatsResponse['header'] = {
    id: record.id,
    code: record.code,
    name: record.name,
    slug: record.slug,
    seatTown: record.seatTown,
    websiteUrl: record.websiteUrl,
    mapUrl: record.mapUrl,
    latitude: toNumber(record.latitude),
    longitude: toNumber(record.longitude),
    population: record.population,
    householdCount: record.householdCount,
    gdpRand: toNumber(record.gdpRand),
    coreEconomicSectors: record.coreEconomicSectors,
    summary: record.summary,
    type: {
      code: record.typeCode,
      name: record.typeName,
      shortLabel: record.typeShortLabel,
    },
    province: {
      code: record.provinceCode,
      abbreviation: record.provinceAbbreviation,
      name: record.provinceName,
      slug: record.provinceSlug,
    },
  };

  const [periods, scopeId] = await Promise.all([
    listMunicipalityPeriods(code),
    resolveMunicipalScope(record.id),
  ]);
  // A window picks the newest period inside it, and nothing when none is.
  // Falling back to a period outside it would show a score for months the
  // visitor has just said they are not asking about.
  const period =
    months && !year
      ? (periods.find((entry) => withinWindow(entry, months)) ?? null)
      : await resolveMunicipalityReadPeriod(code, year, periods);

  const emptyScore: MunicipalityStatsResponse['score'] = {
    value: null,
    valueOutOf100: null,
    assessment: null,
    source: 'stored',
    band: null,
    classification: null,
    previousValue: null,
    change: null,
    changePercent: null,
    reportDate: null,
    basis: null,
  };
  const full = access === 'full';

  // No period published, or no scope row yet. Both mean there is nothing to
  // score against, and both are normal before the first import.
  if (!period || !scopeId) {
    return {
      access,
      period,
      periods,
      header,
      score: emptyScore,
      pillars: [],
      trend: full ? [] : null,
      // Nothing was loaded to decide it from.
      trendGranularity: 'annual',
      growth: null,
      serviceDelivery: full ? [] : null,
      narrative: null,
      insights: full ? [] : null,
      peers: full ? [] : null,
    };
  }

  // The pillars are loaded for an anonymous caller too, though only the first
  // few reach a preview response. The headline is summed from all of them:
  // leaving preview on the stored column would let the same municipality show
  // one score signed out and another signed in.
  // Shared with `loadPillars` rather than read twice, and awaited alongside
  // the rest rather than ahead of them.
  const bandsRequest = loadBands();
  const [[row], pillarRows, bands] = await Promise.all([
    db
      .select({
        overallScore: sciScore.overallScore,
        classification: sciScore.classification,
        basis: sciScore.basis,
        previousOverallScore: sciScore.previousOverallScore,
        scoreChange: sciScore.scoreChange,
        reportDate: sciScore.reportDate,
        riskPosture: sciScore.riskPosture,
        primaryUpgradeDriver: sciScore.primaryUpgradeDriver,
        primaryRiskDiscount: sciScore.primaryRiskDiscount,
        evidenceBase: sciScore.evidenceBase,
        executiveJudgement: sciScore.executiveJudgement,
        movementInterpretation: sciScore.movementInterpretation,
        methodNote: sciScore.methodNote,
        bandCode: scoreBand.code,
        bandName: scoreBand.name,
        bandColourToken: scoreBand.colourToken,
      })
      .from(sciScore)
      .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
      .where(
        and(
          eq(sciScore.indexScopeId, scopeId),
          eq(sciScore.reportingPeriodId, period.id),
          eq(sciScore.isPublished, true),
          isNull(sciScore.supersededAt),
        ),
      )
      .limit(1),
    loadPillars(scopeId, period.id, bandsRequest),
    bandsRequest,
  ]);

  // `SUM(D15:D22)` over the pillar contributions, from their unrounded scores.
  // Null when no pillar can be weighted, which is every scope the two older
  // workbook formats wrote, and then the stored column answers instead.
  const overall = overallScoreFrom(
    pillarRows.map((entry) => ({
      score: entry.exactScore,
      weight: entry.weightApplied,
    })),
  );

  // Publication still gates whether there is a headline at all. The arithmetic
  // decides what the number is, never whether it may be shown.
  const value = row ? (overall?.outOf10 ?? toNumber(row.overallScore)) : null;
  const previousValue = row ? toNumber(row.previousOverallScore) : null;
  // A calculated headline measures its movement from itself. `score_change`
  // was worked out against the stored `overall_score`, so once a corrected
  // reading moves the headline the stored delta reports a movement the page
  // no longer shows. The previous year stays the stored figure: recomputing
  // it would mean loading a second period's readings, and a past year's
  // readings are not what gets corrected.
  const change =
    overall !== null && previousValue !== null
      ? toScoreScale(overall.outOf10 - previousValue)
      : row
        ? toNumber(row.scoreChange)
        : null;

  const score: MunicipalityStatsResponse['score'] = row
    ? {
        value,
        valueOutOf100:
          overall?.outOf100 ?? (value === null ? null : toScoreScale(value * 10)),
        assessment: assessmentFor(value),
        source: overall === null ? 'stored' : 'calculated',
        // Banded from the figure shown, for the reason a pillar is: the
        // stored band belongs to the stored score.
        band:
          overall === null
            ? row.bandCode
              ? {
                  code: row.bandCode,
                  name: row.bandName as string,
                  colourToken: row.bandColourToken as string,
                }
              : null
            : toBand(bandFor(overall.outOf10, bands)),
        classification: row.classification,
        previousValue,
        change,
        changePercent: toChangePercent(change, previousValue),
        reportDate: row.reportDate,
        basis: row.basis,
      }
    : emptyScore;

  // The score, the band and a few pillars are the preview. Everything below
  // is the paid detail, and none of it is even queried for an anonymous caller.
  if (!full) {
    return {
      access,
      period,
      periods,
      header,
      score,
      pillars: PREVIEW_PILLAR_CODES.flatMap((code) =>
        pillarRows.filter((entry) => entry.pillar.code === code),
      ).map(toPreviewPillar),
      trend: null,
      // Nothing was loaded to decide it from.
      trendGranularity: 'annual',
      growth: null,
      serviceDelivery: null,
      narrative: null,
      insights: null,
      peers: null,
    };
  }

  // The span the dashboard is showing: its window, or every period it could
  // show when it has not narrowed to one. `periods` is never empty here,
  // since `period` came out of it or was named by `year`.
  const span =
    months && !year
      ? months
      : {
          start: periods.reduce(
            (min, p) => (p.start < min ? p.start : min),
            period.start,
          ),
          end: periods.reduce((max, p) => (p.end > max ? p.end : max), period.end),
        };

  const [trend, serviceDelivery, peers, insights, growth] = await Promise.all([
    loadTrend(scopeId, record.provinceId, period, months),
    loadServiceDelivery(scopeId, period.id),
    loadPeers(record.id, record.population, period.id, value),
    loadInsights(scopeId, period.id),
    row ? loadGrowth(scopeId, period, span, value, { previousValue, change }) : null,
  ]);

  const pillars = pillarRows.map(toPillarScore);

  return {
    access,
    period,
    periods,
    header,
    score,
    pillars,
    trend: trend.points,
    trendGranularity: trend.granularity,
    growth,
    serviceDelivery,
    peers,
    insights,
    narrative: row
      ? {
          executiveJudgement: row.executiveJudgement,
          riskPosture: row.riskPosture,
          primaryUpgradeDriver: row.primaryUpgradeDriver,
          primaryRiskDiscount: row.primaryRiskDiscount,
          evidenceBase: row.evidenceBase,
          movementInterpretation: row.movementInterpretation,
          methodNote: row.methodNote,
        }
      : null,
  };
}

/**
 * The Key insights bullets for a scope and period.
 *
 * Ordered by type first so the UI can render strengths, then risks, then the
 * rest, without regrouping client side.
 *
 * @returns Every published insight, or an empty list before an analyst has
 *   written any.
 */
async function loadInsights(scopeId: string, periodId: string): Promise<Insight[]> {
  return db
    .select({
      insightType: scopeInsight.insightType,
      displayOrder: scopeInsight.displayOrder,
      body: scopeInsight.body,
      sourceReference: scopeInsight.sourceReference,
    })
    .from(scopeInsight)
    .where(
      and(
        eq(scopeInsight.indexScopeId, scopeId),
        eq(scopeInsight.reportingPeriodId, periodId),
      ),
    )
    .orderBy(asc(scopeInsight.insightType), asc(scopeInsight.displayOrder));
}
