import type {
  ProvinceStats,
  ProvinceStatsResponse,
  TopMunicipality,
} from '@social-contracts/shared/api-types';
import { and, asc, avg, count, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber } from '../db/numeric';
import { indexScope, municipality, province, sciScore, scoreBand } from '../db/schema';
import { newestScore, scoreInPeriod } from '../municipalities/score-join';
import { resolvePeriod } from '../periods/periods.service';

/**
 * Fold the three flattened band columns back into a nested object.
 *
 * The band join is a left join, so all three arrive together or not at all.
 * Testing `bandCode` alone is therefore sufficient, and the assertions on
 * the other two are safe.
 *
 * @param row A selected row carrying the band columns.
 * @returns The band, or null when this row has no band assigned.
 */
function toBand(row: {
  bandCode: string | null;
  bandName: string | null;
  bandColourToken: string | null;
}) {
  return row.bandCode
    ? {
        code: row.bandCode,
        name: row.bandName as string,
        colourToken: row.bandColourToken as string,
      }
    : null;
}

/**
 * Each province's own assessed SCI, from its `provincial` index_scope row.
 *
 * Nine rows at most, so there is nothing to filter: fetch them all and index
 * by province id.
 *
 * @returns Scores keyed by province id. A province with no published score
 *   for the period is simply missing from the map.
 */
async function loadProvinceScores(periodId: string) {
  const rows = await db
    .select({
      provinceId: indexScope.provinceId,
      score: sciScore.overallScore,
      bandCode: scoreBand.code,
      bandName: scoreBand.name,
      bandColourToken: scoreBand.colourToken,
    })
    .from(indexScope)
    .innerJoin(
      sciScore,
      and(
        eq(sciScore.indexScopeId, indexScope.id),
        eq(sciScore.reportingPeriodId, periodId),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
      ),
    )
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    .where(eq(indexScope.scopeType, 'provincial'));

  return new Map(
    rows
      .filter(
        (row): row is typeof row & { provinceId: string } => row.provinceId !== null,
      )
      .map((row) => [row.provinceId, row]),
  );
}

/**
 * Municipality count and mean municipal score, per province.
 *
 * The joins are left joins so `municipalityCount` counts every published
 * municipality, including unscored ones. `count(sciScore.id)` then counts
 * only the rows where the join matched, and `avg` ignores nulls, so both
 * numbers come out of one GROUP BY. Counting `municipality.id` and not `*`
 * matters here: `count(*)` counts the null-padded rows too, which is right
 * for the total and wrong for the scored subset.
 *
 * @param scoreOn Which score counts for each municipality: one shared
 *   period's, or its own newest. See {@link getProvinceStats}.
 * @returns Aggregates keyed by province id. A province with no published
 *   municipalities is absent from the map.
 */
async function loadAggregates(scoreOn: SQL) {
  const rows = await db
    .select({
      provinceId: municipality.provinceId,
      municipalityCount: count(municipality.id),
      scoredMunicipalityCount: count(sciScore.id),
      averageMunicipalScore: avg(sciScore.overallScore),
    })
    .from(municipality)
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .leftJoin(sciScore, scoreOn)
    .where(eq(municipality.isPublished, true))
    .groupBy(municipality.provinceId);

  return new Map(rows.map((row) => [row.provinceId, row]));
}

/**
 * The highest-scoring municipality in each province: the award card.
 *
 * `DISTINCT ON (province_id)` with a matching ORDER BY is the Postgres idiom
 * for greatest-n-per-group. It keeps the first row per province after
 * sorting, so one pass returns nine rows instead of nine correlated
 * subqueries. Postgres requires the ORDER BY to begin with the DISTINCT ON
 * expression, so `provinceId` has to lead.
 *
 * The trailing `name` breaks ties deterministically. Two municipalities on
 * exactly 7.20 would otherwise swap places between requests.
 *
 * @param scoreOn As {@link loadAggregates}, so the winner is drawn from the
 *   scores the average was taken over.
 * @returns The winner keyed by province id. A province with no scored
 *   municipality is absent from the map.
 */
async function loadTopPerProvince(scoreOn: SQL) {
  const rows = await db
    .selectDistinctOn([municipality.provinceId], {
      provinceId: municipality.provinceId,
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      score: sciScore.overallScore,
      bandCode: scoreBand.code,
      bandName: scoreBand.name,
      bandColourToken: scoreBand.colourToken,
    })
    .from(municipality)
    .innerJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .innerJoin(sciScore, scoreOn)
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    .where(eq(municipality.isPublished, true))
    .orderBy(
      asc(municipality.provinceId),
      sql`${sciScore.overallScore} DESC`,
      asc(municipality.name),
    );

  return new Map(rows.map((row) => [row.provinceId, row]));
}

/**
 * Standard competition ranking over nine rows, done in memory.
 *
 * Two provinces tied on 6.80 both get rank 3 and the next gets rank 5, which
 * is what a reader expects from a league table. A SQL window function would
 * do the same thing, but nine rows do not justify pushing it into the queries
 * above, and doing it here keeps the tie rule in one readable place.
 *
 * Unscored provinces stay null. They are not ranked last. "Not assessed
 * yet" and "worst province" are different statements and the UI shows them
 * differently.
 *
 * Assign a competition rank to each scored province, in place.
 *
 * @param entries The province rows. Mutated: `rank` is set on every scored
 *   entry and left null on the rest.
 */
function assignRanks(entries: ProvinceStats[]): void {
  const scored = entries
    .filter((entry): entry is ProvinceStats & { score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score);

  let previousScore: number | null = null;
  let previousRank = 0;

  scored.forEach((entry, index) => {
    const rank = entry.score === previousScore ? previousRank : index + 1;
    entry.rank = rank;
    previousScore = entry.score;
    previousRank = rank;
  });
}

/**
 * Provincial Reports and the Awards page, from one call.
 *
 * Four queries, three of them concurrent. The province list is always the
 * full nine, even before any import, so the screen renders a complete table
 * with empty cells instead of nothing at all.
 *
 * Without a `year` the municipal figures (how many are scored, their average
 * and the top one) take each municipality's own newest score, as the cards on
 * Explore do. Counted in the register's shared period instead, an upload that
 * named its own dates was missing from "scored" and from the average while
 * its card and profile showed a score. The province's own assessment stays
 * in the shared period: it is one row per province, written for the
 * register's periods, and has no upload of its own to be newer than.
 *
 * @param year A reporting period label, which puts every figure in that one
 *   period, or undefined for the default above.
 * @returns All nine provinces with their counts, scores, ranks and award
 *   winners, plus the period the figures came from.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function getProvinceStats(
  year: string | undefined,
): Promise<ProvinceStatsResponse> {
  const [provinces, period] = await Promise.all([
    db
      .select({
        id: province.id,
        code: province.code,
        abbreviation: province.abbreviation,
        name: province.name,
        slug: province.slug,
      })
      .from(province)
      .orderBy(asc(province.displayOrder), asc(province.name)),
    resolvePeriod(year),
  ]);

  if (!period) {
    return {
      period: null,
      provinces: provinces.map((row) => ({
        ...row,
        municipalityCount: 0,
        scoredMunicipalityCount: 0,
        score: null,
        band: null,
        rank: null,
        averageMunicipalScore: null,
        topMunicipality: null,
      })),
    };
  }

  const municipalScore = year ? scoreInPeriod(period.id) : newestScore();

  const [scores, aggregates, tops] = await Promise.all([
    loadProvinceScores(period.id),
    loadAggregates(municipalScore),
    loadTopPerProvince(municipalScore),
  ]);

  const entries: ProvinceStats[] = provinces.map((row) => {
    const scoreRow = scores.get(row.id);
    const aggregate = aggregates.get(row.id);
    const top = tops.get(row.id);

    const topMunicipality: TopMunicipality | null = top
      ? {
          code: top.code,
          name: top.name,
          slug: top.slug,
          score: Number(top.score),
          band: toBand(top),
        }
      : null;

    return {
      ...row,
      municipalityCount: aggregate?.municipalityCount ?? 0,
      scoredMunicipalityCount: aggregate?.scoredMunicipalityCount ?? 0,
      score: scoreRow ? toNumber(scoreRow.score) : null,
      band: scoreRow ? toBand(scoreRow) : null,
      rank: null,
      // avg() returns full precision. Two decimals matches how every other
      // score in the API is presented and how the design renders it.
      averageMunicipalScore: aggregate?.averageMunicipalScore
        ? Number(Number(aggregate.averageMunicipalScore).toFixed(2))
        : null,
      topMunicipality,
    };
  });

  assignRanks(entries);

  return { period, provinces: entries };
}
