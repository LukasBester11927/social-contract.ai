import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { indexScope, municipality } from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import { findOrCreatePeriod, type DatedPeriod } from '../periods/periods.service';

/** A municipality, its municipal scope, and a period, all resolved together. */
export interface MunicipalityPeriodTarget {
  municipalityId: string;
  code: string;
  name: string;
  scopeId: string;
  period: DatedPeriod;
}

/** The inclusive dates an upload says it covers. */
export interface PeriodRange {
  /** `YYYY-MM-DD`. */
  start: string;
  /** `YYYY-MM-DD`, after `start`. */
  end: string;
}

/**
 * Resolve the municipality and period an admin write applies to.
 *
 * Publication state is ignored on the municipality, which is what separates
 * this from the public read path: an import is how a draft municipality gets
 * its numbers in the first place. The period is filed by its dates and
 * created when no period has them, see `findOrCreatePeriod`. The municipality
 * is resolved first so that a code naming nothing does not leave a period
 * behind.
 *
 * Its own module rather than a private helper in the importer, because every
 * admin write against a municipality and period needs exactly these three
 * things resolved the same way, and the second copy of this query is the one
 * that would quietly start allowing something the first does not.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @throws NotFoundError When the code names nothing, or when the
 *   municipality has no `index_scope` row to hang anything on.
 */
export async function resolveMunicipalityPeriod(
  code: string,
  range: PeriodRange,
): Promise<MunicipalityPeriodTarget> {
  const [target] = await db
    .select({
      municipalityId: municipality.id,
      name: municipality.name,
      code: municipality.demarcationCode,
      scopeId: indexScope.id,
    })
    .from(municipality)
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .where(eq(municipality.demarcationCode, code))
    .limit(1);

  if (!target) {
    throw new NotFoundError(`No municipality with code ${code}`);
  }

  if (!target.scopeId) {
    throw new NotFoundError(
      `${target.name} has no municipal index scope, so it cannot carry readings yet`,
    );
  }

  const period = await findOrCreatePeriod(range.start, range.end);

  return { ...target, scopeId: target.scopeId, period };
}
