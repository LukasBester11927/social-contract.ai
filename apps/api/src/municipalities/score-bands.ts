import { db } from '../db/client';
import { scoreBand } from '../db/schema';

/** A score band with its bounds already read as numbers. */
export interface ScoreBandRange {
  id: string;
  code: string;
  name: string;
  colourToken: string;
  min: number;
  max: number;
}

/**
 * Every score band, for resolving scores to bands in memory.
 *
 * Read once per import or per stats request rather than once per score.
 * There are four of them and nine scores to band.
 */
export async function loadBands(): Promise<ScoreBandRange[]> {
  const rows = await db
    .select({
      id: scoreBand.id,
      code: scoreBand.code,
      name: scoreBand.name,
      colourToken: scoreBand.colourToken,
      min: scoreBand.minScore,
      max: scoreBand.maxScore,
    })
    .from(scoreBand);

  return rows.map((row) => ({ ...row, min: Number(row.min), max: Number(row.max) }));
}

/**
 * Which band a score falls in.
 *
 * The importer and the stats page both go through this, so a pillar the page
 * recalculates from corrected readings lands in the band the importer would
 * have given it. The comparison is on numbers, not on the strings the driver
 * hands back: `'7.50' >= band.minScore` compares character by character and
 * quietly gives the wrong answer.
 *
 * @param score Already on the two-decimal scale the page shows. The seeded
 *   bands stop at 8.49 and start again at 8.50, so an unrounded 8.495 falls
 *   between them.
 * @returns Null when the bands do not cover this score, which is a seeding
 *   gap rather than something to fail an import or a page over.
 */
export function bandFor(score: number, bands: ScoreBandRange[]): ScoreBandRange | null {
  return bands.find((band) => score >= band.min && score <= band.max) ?? null;
}
