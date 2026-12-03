import { and, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { indexScope, reportingPeriod, sciScore } from '../db/schema';

/**
 * The `sci_score` join for one shared period: the published, current score
 * of each scope in it.
 *
 * @param periodId Null when no period is published, which matches nothing.
 *   `false` keeps one code path instead of branching the whole query.
 */
export function scoreInPeriod(periodId: string | null): SQL {
  return periodId
    ? (and(
        eq(sciScore.indexScopeId, indexScope.id),
        eq(sciScore.reportingPeriodId, periodId),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
      ) as SQL)
    : sql`false`;
}

/**
 * The `sci_score` join for each scope's own newest published, current score,
 * whatever period it is in.
 *
 * What a municipality's dashboard opens on, by the same order
 * `listMunicipalityPeriods` uses, so a card and the overview it links to show
 * one number. A correlated subquery picking one row per scope: there is at
 * most a handful of scores per scope, and `idx_sci_score_published` is
 * scoped by period rather than scope, so this is a short scan per row.
 *
 * The outer query must have `index_scope` in scope, since that is what the
 * subquery correlates on.
 */
export function newestScore(): SQL {
  return sql`${sciScore.id} = (
    select newest.id from ${sciScore} as newest
    inner join ${reportingPeriod} on ${reportingPeriod.id} = newest.reporting_period_id
    where newest.index_scope_id = ${indexScope.id}
      and newest.is_published
      and newest.superseded_at is null
      and ${reportingPeriod.isPublished}
    order by ${reportingPeriod.periodEnd} desc, ${reportingPeriod.periodStart} desc
    limit 1
  )`;
}
