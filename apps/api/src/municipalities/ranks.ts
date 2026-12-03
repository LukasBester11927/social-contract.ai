import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { indexScope, municipality, sciScore } from '../db/schema';

/**
 * Where every scored municipality sits in the register, for one period.
 *
 * Derived, not read. `sci_score` has `national_rank`, `provincial_rank`,
 * `type_rank` and `national_cohort_size` columns, but nothing writes them:
 * the seed leaves them null and the workbook import has no column to fill
 * them from, so every read of them returned null. Computing them here
 * also means a rank can never contradict the score printed next to it, which
 * a stored copy drifts into the moment a score is corrected without a
 * re-rank.
 *
 * `rank()` rather than `row_number()`, so two municipalities on 6.80 both
 * get rank 3 and the next gets 5. That is standard competition ranking, what
 * a reader expects of a league table, and the same rule
 * `provinces.service.ts` applies to the nine provinces.
 *
 * Every rank is cast to `int`. `rank()` is `bigint`, which node-postgres
 * hands back as a string rather than risk losing digits, and a string would
 * flow all the way to `nationalRank` in the JSON before anyone noticed.
 *
 * The output columns are named `rank_*` rather than after the `sci_score`
 * columns they replace. A caller that left joins this alongside `sci_score`,
 * which both the card list and the awards query do, has both in scope, and
 * an ORDER BY naming a bare `national_rank` is then a 42702 from Postgres:
 * "column reference is ambiguous".
 *
 * The cohort is the whole published register for the period, never the
 * caller's filtered page. "24th of 257" is a fact about the municipality; a
 * rank recomputed over whatever the caller filtered to would answer a
 * different question with the same words.
 *
 * @param periodId The period to rank within, or null when none is published,
 *   in which case the subquery is empty and every left join to it yields
 *   null ranks.
 * @returns A subquery aliased `ranked`, one row per scored municipality.
 */
export function rankedScores(periodId: string | null) {
  const inPeriod = periodId
    ? and(
        eq(sciScore.reportingPeriodId, periodId),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
        eq(municipality.isPublished, true),
      )
    : // No published period, so nothing can be ranked. `false` keeps one code
      // path instead of branching every caller.
      sql`false`;

  const byScore = sql`order by ${sciScore.overallScore} desc`;

  return (
    db
      .select({
        municipalityId: municipality.id,
        national: sql<number>`(rank() over (${byScore}))::int`.as('rank_national'),
        provincial: sql<number>`(rank() over (
        partition by ${municipality.provinceId} ${byScore}
      ))::int`.as('rank_provincial'),
      })
      .from(sciScore)
      // Through `index_scope.municipality_id`, which is set only on the
      // municipal rows, so the national and provincial scores never join and
      // cannot take a place in the ranking.
      .innerJoin(indexScope, eq(indexScope.id, sciScore.indexScopeId))
      .innerJoin(municipality, eq(municipality.id, indexScope.municipalityId))
      .where(inPeriod)
      .as('ranked')
  );
}

/** The `ranked` subquery, for callers that pass it between helpers. */
export type RankedScores = ReturnType<typeof rankedScores>;
