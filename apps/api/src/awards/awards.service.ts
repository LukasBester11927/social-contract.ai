import type {
  AwardCategoryResult,
  AwardsResponse,
  AwardWinner,
} from '@social-contracts/shared/api-types';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber } from '../db/numeric';
import {
  awardCategory,
  indexScope,
  mediaAsset,
  municipality,
  municipalityAward,
  municipalityType,
  province,
  sciScore,
  scoreBand,
} from '../db/schema';
import { assetUrl } from '../media/media.service';
import { rankedScores } from '../municipalities/ranks';
import { resolvePeriod } from '../periods/periods.service';

/**
 * The Awards page for one period.
 *
 * Every category comes back, including ones nobody has won yet. The page
 * then has its full shape from the first load, instead of looking like the
 * site has fewer awards than it does.
 *
 * The score is joined in for display only. It does not decide the winner:
 * that was settled at import time and written to `municipality_award`, so
 * last year's awards stay put when this year's scores land.
 *
 * @param year A reporting period label, or undefined for the latest published.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function getAwards(year: string | undefined): Promise<AwardsResponse> {
  const [categories, period] = await Promise.all([
    db
      .select({
        id: awardCategory.id,
        code: awardCategory.code,
        name: awardCategory.name,
        description: awardCategory.description,
        scopeBasis: awardCategory.scopeBasis,
      })
      .from(awardCategory)
      .orderBy(asc(awardCategory.displayOrder), asc(awardCategory.name)),
    resolvePeriod(year),
  ]);

  const empty: AwardCategoryResult[] = categories.map((row) => ({
    code: row.code,
    name: row.name,
    description: row.description,
    scopeBasis: row.scopeBasis,
    winners: [],
  }));

  if (!period) {
    return { period: null, categories: empty };
  }

  const ranked = rankedScores(period.id);

  const rows = await db
    .select({
      categoryId: municipalityAward.awardCategoryId,
      placement: municipalityAward.placement,
      citation: municipalityAward.citation,
      code: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      seatTown: municipality.seatTown,
      typeCode: municipalityType.code,
      typeShortLabel: municipalityType.shortLabel,
      provinceAbbreviation: province.abbreviation,
      provinceName: province.name,
      bannerKey: mediaAsset.storageKey,
      bannerVisibility: mediaAsset.visibility,
      bannerFilename: mediaAsset.filename,
      score: sciScore.overallScore,
      nationalRank: ranked.national,
      bandCode: scoreBand.code,
      bandName: scoreBand.name,
      bandColourToken: scoreBand.colourToken,
    })
    .from(municipalityAward)
    .innerJoin(municipality, eq(municipality.id, municipalityAward.municipalityId))
    .innerJoin(
      municipalityType,
      eq(municipalityType.id, municipality.municipalityTypeId),
    )
    // Through the municipality, not through `municipality_award.province_id`.
    // That column says which province the award was given in and is null for a
    // national one, whereas the card always wants to say where the winner is.
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .leftJoin(mediaAsset, eq(mediaAsset.id, municipalityAward.bannerAssetId))
    // The winner's own score, through its municipal scope. Left joined: an
    // award can be published before the score row it refers to is.
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .leftJoin(
      sciScore,
      and(
        eq(sciScore.indexScopeId, indexScope.id),
        eq(sciScore.reportingPeriodId, period.id),
        eq(sciScore.isPublished, true),
        isNull(sciScore.supersededAt),
      ),
    )
    // Left joined through a left joined score, so the band is null whenever
    // the score is. `score_band_id` is nullable in its own right too: a score
    // can be published before the banding rules are applied to it.
    .leftJoin(scoreBand, eq(scoreBand.id, sciScore.scoreBandId))
    // Derived, because `sci_score.national_rank` is never written. See
    // `municipalities/ranks.ts`.
    .leftJoin(ranked, eq(ranked.municipalityId, municipality.id))
    .where(
      and(
        eq(municipalityAward.reportingPeriodId, period.id),
        eq(municipalityAward.isPublished, true),
        eq(municipality.isPublished, true),
      ),
    )
    .orderBy(asc(municipalityAward.placement), asc(municipality.name));

  // One pass, but the banner URL is signed rather than looked up, so the map
  // is built from resolved winners instead of inside the loop.
  const winners = await Promise.all(
    rows.map(async (row) => ({
      categoryId: row.categoryId,
      winner: {
        placement: row.placement,
        municipality: {
          code: row.code,
          name: row.name,
          slug: row.slug,
          seatTown: row.seatTown,
          type: { code: row.typeCode, shortLabel: row.typeShortLabel },
        },
        province: {
          abbreviation: row.provinceAbbreviation,
          name: row.provinceName,
        },
        citation: row.citation,
        bannerUrl: row.bannerKey
          ? await assetUrl({
              storageKey: row.bannerKey,
              visibility: row.bannerVisibility as string,
              filename: row.bannerFilename as string,
            })
          : null,
        score: toNumber(row.score),
        band: row.bandCode
          ? {
              code: row.bandCode,
              name: row.bandName as string,
              colourToken: row.bandColourToken as string,
            }
          : null,
        nationalRank: row.nationalRank,
      } satisfies AwardWinner,
    })),
  );

  const byCategory = new Map<string, AwardWinner[]>();

  for (const { categoryId, winner } of winners) {
    const list = byCategory.get(categoryId);
    if (list) {
      list.push(winner);
    } else {
      byCategory.set(categoryId, [winner]);
    }
  }

  return {
    period,
    categories: categories.map((row, i) => ({
      ...empty[i],
      winners: byCategory.get(row.id) ?? [],
    })),
  };
}
