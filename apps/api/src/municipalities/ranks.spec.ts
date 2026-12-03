import { sql } from 'drizzle-orm';
import type { MunicipalityCard } from '@social-contracts/shared/api-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  country,
  indexScope,
  municipality,
  municipalityType,
  province,
  reportingPeriod,
  sciScore,
} from '../db/schema';
import {
  getMunicipalityStats,
  listDashboardMunicipalities,
  listMunicipalities,
} from './municipalities.service';
import { municipalityListSchema } from './municipalities.schemas';

/** Real Postgres, skipped rather than failed when there is none. */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

/**
 * The register this file ranks.
 *
 * Two provinces so that the national and provincial ranks disagree: a
 * municipality that is 2nd nationally can be 1st in its province, and a test
 * where both come out the same number would pass with the partition left off.
 *
 * Bravo and Charlie are tied deliberately. Delta's expected rank of 4, not 3,
 * is the whole difference between `rank()` and `row_number()`.
 */
const REGISTER = [
  { code: 'T001', name: 'Alpha', province: 'EC', type: 'local', score: '9.00' },
  { code: 'T002', name: 'Bravo', province: 'EC', type: 'local', score: '7.00' },
  { code: 'T003', name: 'Charlie', province: 'WC', type: 'metro', score: '7.00' },
  { code: 'T004', name: 'Delta', province: 'WC', type: 'local', score: '5.00' },
  // In the register, never assessed. Not last in the ranking: unranked.
  { code: 'T005', name: 'Echo', province: 'WC', type: 'local', score: null },
] as const;

/** The whole register as the card list serves it, keyed by demarcation code. */
async function cardsByCode(): Promise<Map<string, MunicipalityCard>> {
  const page = await listMunicipalities(municipalityListSchema.parse({}));
  return new Map(page.items.map((item) => [item.code, item]));
}

async function statsFor(code: string) {
  return getMunicipalityStats(code, { year: undefined }, 'preview');
}

describe.skipIf(!reachable)('the derived register', () => {
  beforeAll(async () => {
    // `country` cascades to province, municipality, index_scope and sci_score;
    // `reporting_period` reaches the scores from the other side.
    await db.execute(
      sql`truncate table country, municipality_type, reporting_period cascade`,
    );

    const [za] = await db
      .insert(country)
      .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
      .returning();

    const provinces = await db
      .insert(province)
      .values([
        {
          countryId: za.id,
          code: 'ZA-EC',
          abbreviation: 'EC',
          name: 'Eastern Cape',
          slug: 'eastern-cape',
        },
        {
          countryId: za.id,
          code: 'ZA-WC',
          abbreviation: 'WC',
          name: 'Western Cape',
          slug: 'western-cape',
        },
      ])
      .returning();
    const provinceId = new Map(provinces.map((row) => [row.abbreviation, row.id]));

    const types = await db
      .insert(municipalityType)
      .values([
        { code: 'local', name: 'Local', shortLabel: 'Local', categoryLetter: 'B' },
        { code: 'metro', name: 'Metro', shortLabel: 'Metro', categoryLetter: 'A' },
      ])
      .returning();
    const typeId = new Map(types.map((row) => [row.code, row.id]));

    const [period] = await db
      .insert(reportingPeriod)
      .values({
        label: '2024/25',
        periodStart: '2024-07-01',
        periodEnd: '2025-06-30',
        isPublished: true,
      })
      .returning();

    const rows = await db
      .insert(municipality)
      .values(
        REGISTER.map((entry) => ({
          demarcationCode: entry.code,
          name: entry.name,
          slug: entry.name.toLowerCase(),
          provinceId: provinceId.get(entry.province) as string,
          municipalityTypeId: typeId.get(entry.type) as string,
          isPublished: true,
        })),
      )
      .returning();

    const scopes = await db
      .insert(indexScope)
      .values(
        rows.map((row) => ({
          scopeType: 'municipal',
          countryId: za.id,
          municipalityId: row.id,
          slug: `scope-${row.slug}`,
          displayName: row.name,
        })),
      )
      .returning();
    const scopeId = new Map(
      scopes.map((row) => [row.municipalityId as string, row.id]),
    );

    const scored = REGISTER.filter((entry) => entry.score !== null);
    const byCode = new Map(rows.map((row) => [row.demarcationCode, row.id]));

    await db.insert(sciScore).values(
      scored.map((entry) => ({
        indexScopeId: scopeId.get(byCode.get(entry.code) as string) as string,
        reportingPeriodId: period.id,
        overallScore: entry.score as string,
        // Alpha alone gets a previous score, so `changePercent` has exactly
        // one municipality it can be non-null for.
        previousOverallScore: entry.code === 'T001' ? '8.00' : null,
        scoreChange: entry.code === 'T001' ? '1.00' : null,
        isPublished: true,
      })),
    );
  });

  it('ranks the register nationally and by province', async () => {
    const cards = await cardsByCode();
    const alpha = cards.get('T001');
    const charlie = cards.get('T003');

    expect([alpha?.nationalRank, alpha?.provincialRank]).toEqual([1, 1]);
    // 2nd in the country, but the best in its province.
    expect([charlie?.nationalRank, charlie?.provincialRank]).toEqual([2, 1]);
  });

  it('gives a tie the same rank and skips the one it consumed', async () => {
    const cards = await cardsByCode();
    const bravo = cards.get('T002');
    const delta = cards.get('T004');

    expect(bravo?.nationalRank).toBe(2);
    expect(delta?.nationalRank).toBe(4);
    // Delta is still 2nd of the two municipalities in the Western Cape: the
    // skip belongs to the national partition, where the tie was.
    expect(delta?.provincialRank).toBe(2);
  });

  it('leaves an unassessed municipality unranked rather than last', async () => {
    const echo = (await cardsByCode()).get('T005');

    expect(echo?.score).toBeNull();
    expect([echo?.nationalRank, echo?.provincialRank]).toEqual([null, null]);
  });

  it('leaves ranks off the stats response', async () => {
    expect(await statsFor('T001')).not.toHaveProperty('ranks');
  });

  it('reports the year-on-year move as a percentage of the previous score', async () => {
    const alpha = await statsFor('T001');

    expect(alpha.score.change).toBe(1);
    expect(alpha.score.previousValue).toBe(8);
    expect(alpha.score.changePercent).toBe(12.5);
  });

  it('has no percentage to report without a previous score', async () => {
    const bravo = await statsFor('T002');

    expect(bravo.score.change).toBeNull();
    expect(bravo.score.changePercent).toBeNull();
  });

  it('ranks the card list from the whole register, not the page', async () => {
    const page = await listMunicipalities(
      municipalityListSchema.parse({ province: 'WC', sort: 'rank' }),
    );

    // Charlie and Delta keep their national 2 and 4 even though the filtered
    // page holds two rows. A rank recomputed over the page would read 1 and 2.
    expect(page.items.map((item) => [item.code, item.nationalRank])).toEqual([
      ['T003', 2],
      ['T004', 4],
      ['T005', null],
    ]);
  });

  it('lists every published municipality to the dashboard switcher', async () => {
    const { items, period } = await listDashboardMunicipalities(undefined);

    expect(period?.label).toBe('2024/25');
    expect(items.map((item) => item.name)).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
    ]);
    expect(items[0].score).toBe(9);
    expect(items[0].nationalRank).toBe(1);
    // Every account sees every municipality until entitlement narrows it.
    expect(items[4].score).toBeNull();
  });

  // Last, and once: the pool is process-wide, so closing it in a suite that
  // still has tests behind it takes them out with it.
  afterAll(async () => {
    await closeDatabase();
  });
});
