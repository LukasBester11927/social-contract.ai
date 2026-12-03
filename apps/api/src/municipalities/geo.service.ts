import type { MunicipalityGeoResponse } from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber } from '../db/numeric';
import {
  indexScope,
  municipality,
  municipalityType,
  province,
  sciScore,
  scoreBand,
} from '../db/schema';
import { resolvePeriod } from '../periods/periods.service';
import type { GeoQueryInput } from './municipalities.schemas';

/**
 * Every municipality that can be put on a map, with its score for colouring.
 *
 * A municipality with no coordinates is dropped. There is nowhere to draw it,
 * and a pin at (0, 0) puts Emfuleni in the Gulf of Guinea.
 *
 * A municipality with no score is kept, carrying `score: null`. The map greys
 * those pins instead of hiding them, so a gap in the data reads as a gap and
 * not as a place that does not exist.
 *
 * @param input Validated filters, all optional.
 * @returns Every matching pin, unpaged, plus the period the scores came from.
 * @throws NotFoundError When `input.year` names an unpublished period.
 */
export async function listPins(input: GeoQueryInput): Promise<MunicipalityGeoResponse> {
  const period = await resolvePeriod(input.year);

  const clauses: SQL[] = [
    eq(municipality.isPublished, true),
    isNotNull(municipality.latitude),
    isNotNull(municipality.longitude),
  ];

  if (input.province) {
    clauses.push(
      or(
        inArray(province.abbreviation, input.province),
        inArray(province.code, input.province),
      ) as SQL,
    );
  }

  if (input.type) {
    clauses.push(inArray(municipalityType.code, input.type));
  }

  const rows = await db
    .select({
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      latitude: municipality.latitude,
      longitude: municipality.longitude,
      provinceAbbreviation: province.abbreviation,
      typeShortLabel: municipalityType.shortLabel,
      score: sciScore.overallScore,
      bandCode: scoreBand.code,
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
    // Same trap as the card query: the period and the published flag belong in
    // the ON clause. Move them to WHERE and the left join collapses into an
    // inner one, taking every unscored pin off the map.
    .leftJoin(
      sciScore,
      period
        ? and(
            eq(sciScore.indexScopeId, indexScope.id),
            eq(sciScore.reportingPeriodId, period.id),
            eq(sciScore.isPublished, true),
            isNull(sciScore.supersededAt),
          )
        : sql`false`,
    )
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    .where(and(...clauses))
    .orderBy(asc(municipality.name));

  return {
    period,
    pins: rows.map((row) => ({
      code: row.code,
      name: row.name,
      slug: row.slug,
      // Never null: the isNotNull clauses above guarantee both.
      latitude: toNumber(row.latitude) as number,
      longitude: toNumber(row.longitude) as number,
      provinceAbbreviation: row.provinceAbbreviation,
      typeShortLabel: row.typeShortLabel,
      score: toNumber(row.score),
      band: row.bandCode
        ? { code: row.bandCode, colourToken: row.bandColourToken as string }
        : null,
    })),
  };
}
