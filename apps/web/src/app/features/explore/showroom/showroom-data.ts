import type { ProvinceStats } from '@social-contracts/shared/api-types';

/** How many municipalities the scorecard preview can step through. */
export const SHOWCASE_SIZE = 24;

/**
 * The API path for the municipalities the scorecard preview steps through.
 *
 * The register's own first page in name order, deliberately. A showroom that
 * picked its examples by score would be a leaderboard with the numbers taken
 * off, and the site no longer ranks municipalities against each other.
 */
export function showcaseUrl(): string {
  const query = new URLSearchParams({
    sort: 'name_asc',
    page: '1',
    pageSize: String(SHOWCASE_SIZE),
  });

  return `/municipalities?${query.toString()}`;
}

/**
 * The API path that counts one band's municipalities, each banded
 * by its own newest score.
 *
 * One row is asked for because only `meta.totalItems` is read. The endpoint
 * refuses a page size of 0, and a count route of its own would be a second
 * copy of every filter the list already validates.
 *
 * @param band A `score_band.code`.
 */
export function bandCountUrl(band: string): string {
  const query = new URLSearchParams({ band, page: '1', pageSize: '1' });

  return `/municipalities?${query.toString()}`;
}

/**
 * The mean municipal score across the whole country, on the API's 0 to 10
 * scale.
 *
 * Weighted by each province's scored count rather than averaging the nine
 * averages: KwaZulu-Natal's mean covers over forty municipalities and the
 * Northern Cape's a couple of dozen, and a plain mean of means would let each
 * of them move the national figure by the same amount.
 *
 * @returns Null when no province has a scored municipality yet, which is the
 *   state of a database before the first import.
 */
export function nationalAverage(provinces: readonly ProvinceStats[]): number | null {
  let weighted = 0;
  let count = 0;

  for (const province of provinces) {
    if (province.averageMunicipalScore === null) continue;
    weighted += province.averageMunicipalScore * province.scoredMunicipalityCount;
    count += province.scoredMunicipalityCount;
  }

  return count > 0 ? weighted / count : null;
}

/**
 * Each count as a percentage of their sum, for the widths of a stacked bar.
 *
 * @returns All zeros when every count is zero, rather than the NaN a
 *   division by zero would paint as a bar with no width and no explanation.
 */
export function shares(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);

  return counts.map((count) => (total > 0 ? (count / total) * 100 : 0));
}
