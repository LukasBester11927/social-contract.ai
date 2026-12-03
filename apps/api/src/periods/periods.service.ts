import { and, desc, eq, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import {
  indexScope,
  metricValue,
  municipality,
  reportingPeriod,
  sciScore,
} from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import { periodLabel } from './period-range';

/** The period a public read endpoint is reporting on. */
export interface ResolvedPeriod {
  id: string;
  label: string;
  /** `YYYY-MM-DD`, both inclusive. */
  start: string;
  end: string;
}

const periodColumns = {
  id: reportingPeriod.id,
  label: reportingPeriod.label,
  start: reportingPeriod.periodStart,
  end: reportingPeriod.periodEnd,
};

/**
 * Which period's scores to attach.
 *
 * With no `year`, the period marked `is_current` wins, and only when none is
 * marked the one that starts latest. Not simply the newest: uploads name
 * their own dates, so the newest period is usually a few weeks one
 * municipality reported, and opening the leaderboard on it would show
 * everybody else unscored. Unpublished periods are never selectable from a
 * public endpoint, so an explicit `year` naming one comes back as not found.
 *
 * Every endpoint that reports on a period needs this, so it lives here and
 * not inside one feature folder.
 *
 * @param year A reporting period label (`2024-07-01 to 2025-06-30`), or
 *   undefined for the current one.
 * @returns The period, or null when nothing has been published yet. Null is a
 *   legitimate state before the first import and produces unscored responses
 *   not an error.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function resolvePeriod(
  year: string | undefined,
): Promise<ResolvedPeriod | null> {
  if (year) {
    const [row] = await db
      .select(periodColumns)
      .from(reportingPeriod)
      .where(
        and(eq(reportingPeriod.label, year), eq(reportingPeriod.isPublished, true)),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundError(`No published reporting period labelled ${year}`);
    }
    return row;
  }

  const [row] = await db
    .select(periodColumns)
    .from(reportingPeriod)
    .where(eq(reportingPeriod.isPublished, true))
    .orderBy(desc(reportingPeriod.isCurrent), desc(reportingPeriod.periodStart))
    .limit(1);

  return row ?? null;
}

/**
 * Every period one municipality has something current in, newest first.
 *
 * What the dashboard's period selector offers. "Something" is a published
 * headline or a reading nobody has replaced since, so a period an overlapping
 * upload took over drops out of the list, and one that only ever held
 * provincial or national averages was never in it.
 *
 * Ordered by end date, then start, so of two periods ending together the
 * shorter one comes first, which is the one somebody uploaded more recently
 * in every case this has seen.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @returns Empty before the first upload, and for a code with no municipal
 *   scope.
 */
export async function listMunicipalityPeriods(code: string): Promise<ResolvedPeriod[]> {
  const scopeId = sql`(
    select ${indexScope.id} from ${indexScope}
    inner join ${municipality} on ${municipality.id} = ${indexScope.municipalityId}
    where ${municipality.demarcationCode} = ${code}
      and ${indexScope.scopeType} = 'municipal'
  )`;

  const holdsCurrentData = or(
    sql`exists (
      select 1 from ${sciScore}
      where ${sciScore.reportingPeriodId} = ${reportingPeriod.id}
        and ${sciScore.indexScopeId} = ${scopeId}
        and ${sciScore.isPublished}
        and ${sciScore.supersededAt} is null
    )`,
    sql`exists (
      select 1 from ${metricValue}
      where ${metricValue.reportingPeriodId} = ${reportingPeriod.id}
        and ${metricValue.indexScopeId} = ${scopeId}
        and ${metricValue.supersededAt} is null
    )`,
  );

  return db
    .select(periodColumns)
    .from(reportingPeriod)
    .where(and(eq(reportingPeriod.isPublished, true), holdsCurrentData))
    .orderBy(desc(reportingPeriod.periodEnd), desc(reportingPeriod.periodStart));
}

/**
 * Which period one municipality's own pages report on.
 *
 * With a `year` this is {@link resolvePeriod} and nothing more. Without one
 * it is the first of {@link listMunicipalityPeriods}, the newest period the
 * municipality holds current data in, and only when it holds none the
 * register-wide default.
 *
 * The register-wide default is the wrong answer here since uploads name their
 * own date ranges. A municipality that reported 1 March to 31 August has its
 * numbers in a period nobody else shares, and a dashboard that opened on the
 * financial year would show it unscored beside the upload that just
 * succeeded.
 *
 * Every per-municipality read (the stats, the metric evidence and the
 * action plan) goes through this, so the tabs of one dashboard cannot report
 * on different periods.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @param periods The list, when the caller has already read it for another
 *   reason, as the stats do for the selector.
 * @returns Null before anything is published, as {@link resolvePeriod}.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function resolveMunicipalityReadPeriod(
  code: string,
  year: string | undefined,
  periods?: ResolvedPeriod[],
): Promise<ResolvedPeriod | null> {
  if (year) {
    return resolvePeriod(year);
  }

  const [newest] = periods ?? (await listMunicipalityPeriods(code));

  return newest ?? resolvePeriod(undefined);
}

/** A period as an upload names it. */
export interface DatedPeriod {
  id: string;
  label: string;
  start: string;
  end: string;
}

/** Insert a period, or do nothing when these dates are already filed. */
async function insertPeriod(start: string, end: string): Promise<DatedPeriod | null> {
  const [row] = await db
    .insert(reportingPeriod)
    .values({
      label: periodLabel(start, end),
      periodStart: start,
      periodEnd: end,
      isPublished: true,
      publishedAt: sql`now()`,
    })
    .onConflictDoNothing()
    .returning({ id: reportingPeriod.id, label: reportingPeriod.label });

  return row ? { ...row, start, end } : null;
}

/** The period with exactly these dates, if the register has one. */
async function findPeriod(start: string, end: string): Promise<DatedPeriod | null> {
  const [row] = await db
    .select({ id: reportingPeriod.id, label: reportingPeriod.label })
    .from(reportingPeriod)
    .where(
      and(eq(reportingPeriod.periodStart, start), eq(reportingPeriod.periodEnd, end)),
    )
    .limit(1);

  return row ? { ...row, start, end } : null;
}

/**
 * The period an upload covering these dates is filed under, created when the
 * register has none.
 *
 * Periods are shared, so two municipalities reporting the same dates land on
 * one row and stay comparable. A new one is created published: an upload is
 * the only way a period gets its numbers, nothing in the API publishes one
 * afterwards, and an unpublished period is unreadable by every dashboard.
 * Creating one exposes nothing on its own, since a municipality still has to
 * be published to be seen.
 *
 * An insert refused on a unique index is a concurrent upload of the same
 * dates that got there first, so the row is read back. The label is the
 * dates, so it cannot collide with anything the range does not.
 *
 * Runs outside the import transaction on purpose. A period is register-wide
 * reference data, and a rejected file leaving a period behind is harmless;
 * the `dataset_import` row needs the period to exist either way.
 *
 * @param start Inclusive `YYYY-MM-DD`, already validated.
 * @param end Inclusive `YYYY-MM-DD`, after `start`.
 */
export async function findOrCreatePeriod(
  start: string,
  end: string,
): Promise<DatedPeriod> {
  const existing = await findPeriod(start, end);

  if (existing) {
    return existing;
  }

  const filed = (await insertPeriod(start, end)) ?? (await findPeriod(start, end));

  if (!filed) {
    // The insert was refused and the range is still not there, which no
    // unique index on the table can explain.
    throw new Error(`Could not file a reporting period for ${start} to ${end}`);
  }

  return filed;
}
