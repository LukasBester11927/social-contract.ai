import { and, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import {
  datasetImport,
  indexScope,
  metricDefinition,
  metricValue,
  reportingPeriod,
  sciPillarScore,
  sciScore,
} from '../db/schema';
import type { MunicipalityPeriodTarget } from '../municipalities/resolve-target';

/** A period an upload took over, as the response reports it. */
export interface SupersededPeriod {
  id: string;
  label: string;
  start: string;
  end: string;
}

/**
 * Which rows an upload replaces.
 *
 * `readings` is a flat file, which writes readings and nothing else, so it
 * replaces readings and nothing else: a corrected sheet of values must not
 * take the headline and the pillar breakdown down with it. `workbook` writes
 * the pillar scores and the headline as well and replaces all three, except
 * the context indicators, which come from a different file and which the
 * workbook has no notion of.
 */
export type SupersedeScope = 'readings' | 'workbook';

/**
 * Hold the scope row until the transaction ends, so one municipality's
 * uploads apply one at a time.
 *
 * Exported for a writer that has to read what it is about to replace before
 * {@link supersedeOverlapping} runs: without the lock taken first, another
 * upload could replace the same rows between the read and the stamp. Taking
 * it twice in one transaction is harmless.
 */
export async function lockScope(tx: Tx, scopeId: string): Promise<void> {
  await tx
    .select({ id: indexScope.id })
    .from(indexScope)
    .where(eq(indexScope.id, scopeId))
    .for('update');
}

/**
 * Retire every row this scope holds in a period overlapping the upload's,
 * before the upload writes its own.
 *
 * This is what "the newer upload wins" means. An upload names its own dates,
 * so a correction for 1 March to 31 August lands on a different period from
 * the financial year it corrects, and an upsert on the grain would leave both
 * on file and both readable. Overlap is the test rather than an exact match
 * because that is the case uploads now produce.
 *
 * Sharing only a boundary day is not an overlap. Both dates are inclusive,
 * and people enter consecutive months as 1 August to 1 September and then
 * 1 September to 1 October, so counting the shared day made every monthly
 * upload replace the one before it and the chart never held more than the
 * latest month. Two ranges overlap here when each starts strictly before
 * the other ends; a correction that really does cover the same dates still
 * shares more than one day with them, since a period is at least two.
 *
 * Nothing is deleted. Rows are stamped `superseded_at`, every read filters
 * them out, and the grain's unique index only counts the unstamped ones, so
 * what a municipality reported before a correction can still be answered.
 * The `dataset_import` rows whose readings were replaced are pointed at this
 * one, which is how to get from an old import to whatever replaced it.
 *
 * The scope row is locked first, see {@link lockScope}. Two uploads for one
 * municipality at once would otherwise each retire the other's predecessor,
 * both insert, and leave the second to fail on the unique index with a 500.
 *
 * @param importId The upload doing the replacing, already recorded.
 * @returns The periods that had something replaced, oldest first. Empty for
 *   the first upload into a range, and the target period itself appears when
 *   the upload re-covers exactly the same dates.
 */
export async function supersedeOverlapping(
  tx: Tx,
  target: MunicipalityPeriodTarget,
  importId: string,
  scope: SupersedeScope,
): Promise<SupersededPeriod[]> {
  await lockScope(tx, target.scopeId);

  const overlapping = await tx
    .select({
      id: reportingPeriod.id,
      label: reportingPeriod.label,
      start: reportingPeriod.periodStart,
      end: reportingPeriod.periodEnd,
    })
    .from(reportingPeriod)
    .where(
      and(
        lt(reportingPeriod.periodStart, target.period.end),
        gt(reportingPeriod.periodEnd, target.period.start),
      ),
    )
    .orderBy(reportingPeriod.periodStart);

  if (overlapping.length === 0) {
    return [];
  }

  const periodIds = overlapping.map((period) => period.id);

  const readingsInScope = and(
    eq(metricValue.indexScopeId, target.scopeId),
    inArray(metricValue.reportingPeriodId, periodIds),
    isNull(metricValue.supersededAt),
    scope === 'workbook'
      ? inArray(
          metricValue.metricDefinitionId,
          tx
            .select({ id: metricDefinition.id })
            .from(metricDefinition)
            .where(eq(metricDefinition.metricType, 'sci_metric')),
        )
      : undefined,
  );

  const retired = [
    ...(await tx
      .update(metricValue)
      .set({ supersededAt: sql`now()` })
      .where(readingsInScope)
      .returning({
        periodId: metricValue.reportingPeriodId,
        importId: metricValue.sourceImportId,
      })),
  ];

  if (scope === 'workbook') {
    retired.push(
      ...(await tx
        .update(sciPillarScore)
        .set({ supersededAt: sql`now()` })
        .where(
          and(
            eq(sciPillarScore.indexScopeId, target.scopeId),
            inArray(sciPillarScore.reportingPeriodId, periodIds),
            isNull(sciPillarScore.supersededAt),
          ),
        )
        .returning({
          periodId: sciPillarScore.reportingPeriodId,
          importId: sciPillarScore.sourceImportId,
        })),
      ...(await tx
        .update(sciScore)
        .set({ supersededAt: sql`now()` })
        .where(
          and(
            eq(sciScore.indexScopeId, target.scopeId),
            inArray(sciScore.reportingPeriodId, periodIds),
            isNull(sciScore.supersededAt),
          ),
        )
        .returning({
          periodId: sciScore.reportingPeriodId,
          importId: sciScore.sourceImportId,
        })),
    );
  }

  // Seeded rows have no import behind them, so there is nothing to point.
  const replacedImports = [
    ...new Set(retired.flatMap((row) => (row.importId ? [row.importId] : []))),
  ];

  if (replacedImports.length > 0) {
    await tx
      .update(datasetImport)
      .set({ supersededByImportId: importId, supersededAt: sql`now()` })
      .where(
        and(
          inArray(datasetImport.id, replacedImports),
          ne(datasetImport.id, importId),
          isNull(datasetImport.supersededAt),
        ),
      );
  }

  const touched = new Set(retired.map((row) => row.periodId));

  return overlapping.filter((period) => touched.has(period.id));
}
