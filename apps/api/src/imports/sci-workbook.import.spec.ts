import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { db, pingDatabase } from '../db/client';
import {
  country,
  dataset,
  datasetImport,
  indexScope,
  metricDefinition,
  metricValue,
  municipality,
  municipalityType,
  pillar,
  province,
  reportingPeriod,
  sciPillarScore,
  sciScore,
  scoreBand,
  users,
} from '../db/schema';
import {
  municipalityListSchema,
  municipalityStatsQuerySchema,
} from '../municipalities/municipalities.schemas';
import {
  getMunicipalityStats,
  listMunicipalities,
} from '../municipalities/municipalities.service';
// Aliased to the names this file already used, so the fixture moving out of
// it is a change of one import rather than of every call below.
import {
  buildSciWorkbook as workbook,
  SCI_FIXTURE_YEAR,
  TWO_PILLARS as twoPillars,
} from './sci-workbook.fixture';
import { getProvinceStats } from '../provinces/provinces.service';
import { importMetricValues } from './metric-import.service';

/** Real Postgres, skipped rather than failed when there is none. */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

// The archive step puts the uploaded file in the bucket, which a unit test has
// no business reaching. Everything it protects is tested in media.service.
vi.mock('../media/media.service', () => ({
  storeAsset: vi.fn(async () => ({ id: null })),
}));

const CODE = 'GT999';
const YEAR = SCI_FIXTURE_YEAR;
/** The dates the fixture period is created with below. */
const FIXTURE_RANGE = { start: '2025-07-01', end: '2026-06-30' };

let userId: string;
let scopeId: string;
let municipalityId: string;
let periodId: string;

/**
 * Upload a workbook the way the admin route does.
 *
 * @param period Defaults to the fixture's own financial year.
 */
async function upload(
  file: Buffer,
  filename = 'sci-dashboard.xlsx',
  period: { start: string; end: string } = FIXTURE_RANGE,
) {
  return importMetricValues({
    code: CODE,
    period,
    file: { buffer: file, originalname: filename },
    userId,
  });
}

/**
 * Every current reading for this municipality and period, keyed by metric
 * code. Superseded rows are left out, as every read path leaves them out.
 */
async function readings() {
  const rows = await db
    .select({
      code: metricDefinition.code,
      pillarId: metricDefinition.pillarId,
      unit: metricDefinition.unit,
      unitLabel: metricDefinition.unitLabel,
      score: metricValue.score,
      rawValue: metricValue.rawValue,
      rawValueText: metricValue.rawValueText,
      assessment: metricValue.assessment,
      weightWithinPillar: metricValue.weightWithinPillar,
      isCogtaPriority: metricValue.isCogtaPriority,
      evidenceReference: metricValue.evidenceReference,
      dataStatus: metricValue.dataStatus,
    })
    .from(metricValue)
    .innerJoin(
      metricDefinition,
      eq(metricDefinition.id, metricValue.metricDefinitionId),
    )
    .where(
      and(
        eq(metricValue.indexScopeId, scopeId),
        eq(metricValue.reportingPeriodId, periodId),
        isNull(metricValue.supersededAt),
      ),
    );

  return new Map(rows.map((row) => [row.code, row]));
}

describe.skipIf(!reachable)('importMetricValues, SCI workbook', () => {
  beforeAll(async () => {
    // `municipality_type` is truncated too, even though nothing here scopes
    // to it: `country ... cascade` does not reach it, and the fixture below
    // inserts the same `metro` code every run.
    await db.execute(
      sql`truncate table users, country, municipality_type, pillar, score_band,
          reporting_period, dataset cascade`,
    );

    const [admin] = await db
      .insert(users)
      .values({ email: 'importer@example.test', passwordHash: 'x' })
      .returning();
    userId = admin.id;

    const [za] = await db
      .insert(country)
      .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
      .returning();

    const [gauteng] = await db
      .insert(province)
      .values({
        countryId: za.id,
        code: 'ZA-GP',
        name: 'Gauteng',
        abbreviation: 'GP',
        slug: 'gauteng',
      })
      .returning();

    const [metro] = await db
      .insert(municipalityType)
      .values({
        code: 'metro',
        name: 'Metropolitan',
        shortLabel: 'Metro',
        categoryLetter: 'A',
      })
      .returning();

    const [record] = await db
      .insert(municipality)
      .values({
        demarcationCode: CODE,
        name: 'Municipality X',
        slug: 'municipality-x',
        provinceId: gauteng.id,
        municipalityTypeId: metro.id,
        isPublished: true,
      })
      .returning();
    municipalityId = record.id;

    const [scope] = await db
      .insert(indexScope)
      .values({
        scopeType: 'municipal',
        countryId: za.id,
        municipalityId: record.id,
        slug: 'municipality-x',
        displayName: 'Municipality X',
      })
      .returning();
    scopeId = scope.id;

    const [period] = await db
      .insert(reportingPeriod)
      .values({
        label: YEAR,
        periodStart: '2025-07-01',
        periodEnd: '2026-06-30',
        // The read path serves published periods only, and the tests below
        // read. The import itself does not care either way, which is the
        // point: a draft period is exactly what an import is for.
        isPublished: true,
      })
      .returning();
    periodId = period.id;

    await db.insert(scoreBand).values([
      {
        code: 'strong',
        name: 'Strong',
        minScore: '7.00',
        maxScore: '10.00',
        colourToken: 'green-500',
      },
      {
        code: 'functional',
        name: 'Functional',
        minScore: '0.00',
        maxScore: '6.99',
        colourToken: 'amber-500',
      },
    ]);

    await db.insert(dataset).values({
      name: 'Test uploads',
      sourceType: 'workbook',
      isActive: true,
    });
  });

  beforeEach(async () => {
    // Every test starts from a period with nothing imported into it. The
    // pillars are reseeded so a test that retitles one cannot leave the next
    // matching against its leftovers, and `sci_score` is cleared alongside
    // them because it hangs off the scope rather than off a pillar and would
    // otherwise survive the cascade.
    await db.execute(sql`truncate table pillar, sci_score cascade`);
    await db.insert(pillar).values([
      { code: 'audit_outcomes', name: 'Audit Outcomes', displayOrder: 1 },
      { code: 'procurement_scm', name: 'Procurement and SCM', displayOrder: 2 },
    ]);
  });

  afterAll(async () => {
    await db.execute(
      sql`truncate table users, country, municipality_type, pillar, score_band cascade`,
    );
  });

  it('writes the catalogue, the readings, the pillars and the headline', async () => {
    const report = await upload(await workbook(twoPillars));

    expect(report.status).toBe('applied');
    expect(report.format).toBe('sci_workbook');
    expect(report.issues).toEqual([]);
    expect(report.rowCount).toBe(3);
    expect(report.acceptedRowCount).toBe(3);

    // 8 * 0.6 + 6 * 0.4 = 7.2
    expect(report.scores?.overallScore).toBe(7.2);
    expect(report.scores?.pillars).toEqual([
      {
        code: 'audit_outcomes',
        name: 'Audit Outcomes',
        score: 8,
        weightApplied: 0.6,
        dataCompleteness: 1,
        metricCount: 2,
      },
      {
        code: 'procurement_scm',
        name: 'Procurement and SCM',
        score: 6,
        weightApplied: 0.4,
        // Worked out from the one metric, which is available, rather than the
        // 0.75 the sheet prints: the same answer the stats page gives.
        dataCompleteness: 1,
        metricCount: 1,
      },
    ]);

    const [headline] = await db
      .select()
      .from(sciScore)
      .where(
        and(
          eq(sciScore.indexScopeId, scopeId),
          eq(sciScore.reportingPeriodId, periodId),
        ),
      );

    expect(headline.overallScore).toBe('7.20');
    // Published by the import itself. Nothing in the API releases a score, so
    // a draft here would be a headline the dashboard could never show, beside
    // pillar scores that have no such flag and appear immediately.
    expect(headline.isPublished).toBe(true);
    expect(headline.scoreBandId).not.toBeNull();
  });

  it('keeps a phrase reading as text and a quantity as a number', async () => {
    await upload(await workbook(twoPillars));
    const rows = await readings();

    expect(rows.get('audit_outcomes.audit_opinion')).toMatchObject({
      rawValue: null,
      rawValueText: 'Unqualified - limited non-material findings',
      unit: 'status',
      unitLabel: 'enum',
      score: '8.00',
      assessment: 'Strong',
      dataStatus: 'reported',
    });

    expect(rows.get('audit_outcomes.repeat_audit_findings')).toMatchObject({
      rawValue: '18.0000',
      rawValueText: null,
      unit: 'percent',
      isCogtaPriority: true,
    });

    expect(rows.get('procurement_scm.irregular_expenditure')).toMatchObject({
      rawValue: '1.4000',
      unit: 'percent',
      unitLabel: '% total expenditure',
    });
  });

  it('files each metric under the pillar whose sheet it came from', async () => {
    await upload(await workbook(twoPillars));

    const pillars = new Map(
      (await db.select({ id: pillar.id, code: pillar.code }).from(pillar)).map(
        (row) => [row.id, row.code],
      ),
    );
    const rows = await readings();

    expect(
      pillars.get(rows.get('audit_outcomes.audit_opinion')?.pillarId as string),
    ).toBe('audit_outcomes');
    expect(
      pillars.get(
        rows.get('procurement_scm.irregular_expenditure')?.pillarId as string,
      ),
    ).toBe('procurement_scm');
  });

  it('carries the prose sections onto the pillar rows', async () => {
    await upload(await workbook(twoPillars));

    const [row] = await db
      .select()
      .from(sciPillarScore)
      .innerJoin(pillar, eq(pillar.id, sciPillarScore.pillarId))
      .where(
        and(
          eq(sciPillarScore.indexScopeId, scopeId),
          eq(pillar.code, 'audit_outcomes'),
        ),
      );

    expect(row.sci_pillar_score).toMatchObject({
      score: '8.00',
      weightApplied: '0.6000',
      weightedScore: '4.8000',
      dataCompleteness: '1.0000',
      judgement: 'Collection is improving.',
      keyUpdate: 'The municipality disputes one finding.',
    });
  });

  it('fills the profile block in from the summary sheet', async () => {
    await upload(await workbook(twoPillars));

    const [record] = await db
      .select()
      .from(municipality)
      .where(eq(municipality.id, municipalityId));

    expect(record).toMatchObject({
      population: 485000,
      gdpRand: '42000000000.00',
      coreEconomicSectors: 'Agriculture, Finance',
      websiteUrl: 'https://example.test/',
    });
    // The register owns which municipality a demarcation code names, so the
    // workbook's own title never overwrites it.
    expect(record.name).toBe('Municipality X');
  });

  it("dates the headline by the summary sheet's last update", async () => {
    await upload(
      await workbook(twoPillars, { lastUpdate: new Date(Date.UTC(2026, 8, 1)) }),
    );

    const [headline] = await db
      .select()
      .from(sciScore)
      .where(eq(sciScore.indexScopeId, scopeId));

    expect(headline.reportDate).toBe('2026-09-01');

    await upload(
      await workbook(twoPillars, { lastUpdate: new Date(Date.UTC(2026, 9, 15)) }),
    );

    const [reimported] = await db
      .select()
      .from(sciScore)
      .where(and(eq(sciScore.indexScopeId, scopeId), isNull(sciScore.supersededAt)));

    expect(reimported.reportDate).toBe('2026-10-15');
  });

  it('dates the headline by the import when the sheet states no last update', async () => {
    await upload(await workbook(twoPillars));

    const {
      rows: [{ today }],
    } = await db.execute<{ today: string }>(sql`select current_date::text as today`);
    const [headline] = await db
      .select()
      .from(sciScore)
      .where(eq(sciScore.indexScopeId, scopeId));

    expect(headline.reportDate).toBe(today);
  });

  it('replaces the readings when a corrected file is uploaded', async () => {
    await upload(await workbook(twoPillars));

    const corrected = structuredClone(twoPillars);
    // 5 is <= 10 on the ladder, so a 9. The printed pillar score is left at 8
    // on purpose: it is Excel's cache, and the import no longer reads it.
    corrected[0].metrics[1].raw = 5;
    corrected[0].metrics[1].score = 9;

    const report = await upload(await workbook(corrected));

    expect(report.status).toBe('applied');
    expect((await readings()).size).toBe(3);
    expect(
      (await readings()).get('audit_outcomes.repeat_audit_findings'),
    ).toMatchObject({
      rawValue: '5.0000',
      score: '9.00',
    });

    const rows = await db
      .select()
      .from(sciScore)
      .where(and(eq(sciScore.indexScopeId, scopeId), isNull(sciScore.supersededAt)));

    // One current headline, not two: (8 + 9) / 2 = 8.5, then
    // 8.5 * 0.6 + 6 * 0.4 = 7.5
    expect(rows).toHaveLength(1);
    expect(rows[0].overallScore).toBe('7.50');
    expect(report.supersededPeriods.map((period) => period.label)).toEqual([YEAR]);
  });

  it('keeps what a re-upload replaced, and says which import replaced it', async () => {
    const first = await upload(await workbook(twoPillars));
    const second = await upload(await workbook(twoPillars));

    const kept = await db
      .select({ overallScore: sciScore.overallScore })
      .from(sciScore)
      .where(and(eq(sciScore.indexScopeId, scopeId), isNotNull(sciScore.supersededAt)));

    expect(kept).toEqual([{ overallScore: '7.20' }]);

    const keptReadings = await db
      .select({ id: metricValue.id })
      .from(metricValue)
      .where(
        and(eq(metricValue.indexScopeId, scopeId), isNotNull(metricValue.supersededAt)),
      );

    expect(keptReadings).toHaveLength(3);

    const [replaced] = await db
      .select({ supersededByImportId: datasetImport.supersededByImportId })
      .from(datasetImport)
      .where(eq(datasetImport.id, first.importId));

    expect(replaced.supersededByImportId).toBe(second.importId);
  });

  it('carries the analyst prose across to the reading that replaces it', async () => {
    await upload(await workbook(twoPillars));
    await db
      .update(metricValue)
      .set({ evidenceText: 'Checked against the AG report' })
      .where(eq(metricValue.indexScopeId, scopeId));

    await upload(await workbook(twoPillars));

    const current = await db
      .select({ evidenceText: metricValue.evidenceText })
      .from(metricValue)
      .where(
        and(eq(metricValue.indexScopeId, scopeId), isNull(metricValue.supersededAt)),
      );

    expect(current).toHaveLength(3);
    expect(
      current.every((row) => row.evidenceText === 'Checked against the AG report'),
    ).toBe(true);
  });

  describe('a range that overlaps without matching', () => {
    // Part of 2025/26 and not the whole of it, so the upload files a period
    // of its own, which is removed afterwards so it cannot leak into another
    // suite's register.
    const PART_YEAR = { start: '2026-01-01', end: '2026-03-31' };
    const NEXT_PART = { start: '2026-04-01', end: '2026-05-31' };
    // Consecutive months as people enter them, sharing their boundary day,
    // and both after the fixture's financial year ends.
    const AUGUST = { start: '2026-08-01', end: '2026-09-01' };
    const SEPTEMBER = { start: '2026-09-01', end: '2026-10-01' };
    const CREATED = [PART_YEAR, NEXT_PART, AUGUST, SEPTEMBER].map(
      (range) => range.start,
    );

    afterEach(async () => {
      const created = await db
        .select({ id: reportingPeriod.id })
        .from(reportingPeriod)
        .where(inArray(reportingPeriod.periodStart, CREATED));
      const ids = created.map((row) => row.id);

      if (ids.length > 0) {
        await db
          .delete(datasetImport)
          .where(inArray(datasetImport.reportingPeriodId, ids));
        await db.delete(reportingPeriod).where(inArray(reportingPeriod.id, ids));
      }
    });

    it('files the dates as a period of their own', async () => {
      const report = await upload(await workbook(twoPillars), undefined, PART_YEAR);

      expect(report.status).toBe('applied');
      expect(report.period).toMatchObject({
        label: '2026-01-01 to 2026-03-31',
        start: '2026-01-01',
        end: '2026-03-31',
      });
    });

    it('takes over from the period it overlaps', async () => {
      await upload(await workbook(twoPillars));

      const corrected = structuredClone(twoPillars);
      corrected[0].metrics[1].raw = 5;
      corrected[0].metrics[1].score = 9;

      const report = await upload(await workbook(corrected), undefined, PART_YEAR);

      expect(report.supersededPeriods.map((period) => period.label)).toEqual([YEAR]);
      // Nothing current is left in 2025/26 for this municipality.
      expect((await readings()).size).toBe(0);

      // With no period asked for, the dashboard opens on the newest data
      // rather than on the financial year it replaced.
      const stats = await getMunicipalityStats(CODE, {} as never, 'full');

      expect(stats.period?.label).toBe('2026-01-01 to 2026-03-31');
      expect(stats.score.value).toBe(7.5);

      // And the chart follows it: months now, with the replaced financial
      // year gone from the line rather than plotted among them.
      expect(stats.trendGranularity).toBe('monthly');
      expect(stats.trend).toEqual([
        expect.objectContaining({
          periodStart: '2026-01-01',
          periodEnd: '2026-03-31',
          municipality: 7.5,
        }),
      ]);
    });

    it('draws every short upload on the chart, in date order', async () => {
      await upload(await workbook(twoPillars), undefined, NEXT_PART);
      await upload(await workbook(twoPillars), undefined, PART_YEAR);

      const stats = await getMunicipalityStats(CODE, {} as never, 'full');

      expect(stats.trendGranularity).toBe('monthly');
      expect(stats.trend?.map((point) => point.periodStart)).toEqual([
        PART_YEAR.start,
        NEXT_PART.start,
      ]);
    });

    it('keeps a month that only shares its boundary day with the next', async () => {
      await upload(await workbook(twoPillars), undefined, AUGUST);
      const report = await upload(await workbook(twoPillars), undefined, SEPTEMBER);

      expect(report.supersededPeriods).toEqual([]);

      const stats = await getMunicipalityStats(CODE, {} as never, 'full');

      expect(stats.trend?.map((point) => point.periodStart)).toEqual([
        AUGUST.start,
        SEPTEMBER.start,
      ]);
      expect(stats.periods.map((period) => period.start)).toEqual([
        SEPTEMBER.start,
        AUGUST.start,
      ]);
    });

    it('reports on the newest period inside a window of months', async () => {
      await upload(await workbook(twoPillars), undefined, AUGUST);
      await upload(await workbook(twoPillars), undefined, SEPTEMBER);

      // September is entered as running to 1 October, and is still September.
      const august = await getMunicipalityStats(
        CODE,
        municipalityStatsQuerySchema.parse({ from: '2026-08', to: '2026-08' }),
        'full',
      );
      expect(august.period?.start).toBe(AUGUST.start);
      expect(august.trend?.map((point) => point.periodStart)).toEqual([AUGUST.start]);

      const both = await getMunicipalityStats(
        CODE,
        municipalityStatsQuerySchema.parse({ from: '2026-08', to: '2026-09' }),
        'full',
      );
      expect(both.period?.start).toBe(SEPTEMBER.start);
      expect(both.trend).toHaveLength(2);

      // Nothing inside the window is nothing, not the newest period outside it.
      const empty = await getMunicipalityStats(
        CODE,
        municipalityStatsQuerySchema.parse({ from: '2027-01', to: '2027-02' }),
        'full',
      );
      expect(empty.period).toBeNull();
      expect(empty.score.value).toBeNull();
      // The selector's options do not shrink to the window.
      expect(empty.periods).toHaveLength(2);
    });

    it('measures growth from the previous month over a window shorter than a year', async () => {
      await upload(await workbook(twoPillars), undefined, AUGUST);
      await upload(await workbook(twoPillars), undefined, SEPTEMBER);

      // August sits outside a window of September alone and is still what
      // September is compared with.
      const stats = await getMunicipalityStats(
        CODE,
        municipalityStatsQuerySchema.parse({ from: '2026-09', to: '2026-09' }),
        'full',
      );

      expect(stats.growth).toMatchObject({
        basis: 'monthly',
        comparedWith: { start: AUGUST.start },
        previousValue: stats.score.value,
        change: 0,
        changePercent: 0,
      });
    });

    it('draws years again when a year is selected', async () => {
      await upload(await workbook(twoPillars));
      await upload(await workbook(twoPillars), undefined, AUGUST);

      const newest = await getMunicipalityStats(CODE, {} as never, 'full');
      expect(newest.trendGranularity).toBe('monthly');
      expect(newest.periods.map((period) => period.label)).toEqual([
        '2026-08-01 to 2026-09-01',
        YEAR,
      ]);

      const year = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');
      expect(year.period?.label).toBe(YEAR);
      expect(year.trendGranularity).toBe('annual');
      expect(year.trend?.map((point) => point.periodLabel)).toEqual([YEAR]);
    });

    it("scores a card and the province figures by the municipality's own newest period", async () => {
      // The register's current period holds nothing for this municipality;
      // its only score is in a month it uploaded afterwards.
      await db
        .update(reportingPeriod)
        .set({ isCurrent: true })
        .where(eq(reportingPeriod.id, periodId));

      try {
        await upload(await workbook(twoPillars), undefined, AUGUST);
        const input = municipalityListSchema.parse({ search: CODE });

        const register = await listMunicipalities(input);
        const picker = await listMunicipalities(input, { newestPerMunicipality: true });

        expect(register.items[0].score).toBeNull();
        expect(picker.items[0].score).toBe(7.2);
        expect(picker.period).toBeNull();

        // Explore's figures count it too, unless a period is named.
        const scored = (stats: Awaited<ReturnType<typeof getProvinceStats>>) =>
          stats.provinces.reduce((sum, p) => sum + p.scoredMunicipalityCount, 0);
        const newest = await getProvinceStats(undefined);
        const shared = await getProvinceStats(YEAR);
        expect(scored(newest)).toBe(scored(shared) + 1);
      } finally {
        await db
          .update(reportingPeriod)
          .set({ isCurrent: false })
          .where(eq(reportingPeriod.id, periodId));
      }
    });

    it('is replaced in turn by a later upload for the whole year', async () => {
      await upload(await workbook(twoPillars), undefined, PART_YEAR);
      const report = await upload(await workbook(twoPillars));

      expect(report.supersededPeriods.map((period) => period.label)).toEqual([
        '2026-01-01 to 2026-03-31',
      ]);
      expect((await readings()).size).toBe(3);

      const stats = await getMunicipalityStats(CODE, {} as never, 'full');
      expect(stats.period?.label).toBe(YEAR);
      expect(stats.trendGranularity).toBe('annual');
      expect(stats.trend?.map((point) => point.periodLabel)).toEqual([YEAR]);
    });
  });

  it('replaces nothing when the upload is rejected', async () => {
    await upload(await workbook(twoPillars));

    const broken = structuredClone(twoPillars);
    broken[1].metrics[0].status = 'MAYBE';

    const report = await upload(await workbook(broken));

    expect(report.status).toBe('rejected');
    expect(report.supersededPeriods).toEqual([]);
    expect((await readings()).size).toBe(3);
  });

  it('drops a reading for a metric the new workbook no longer lists', async () => {
    await upload(await workbook(twoPillars));

    const shortened = structuredClone(twoPillars);
    shortened[0].metrics = shortened[0].metrics.slice(0, 1);

    await upload(await workbook(shortened));
    const rows = await readings();

    expect([...rows.keys()].sort()).toEqual([
      'audit_outcomes.audit_opinion',
      'procurement_scm.irregular_expenditure',
    ]);
  });

  it('does not republish a score somebody has withdrawn', async () => {
    await upload(await workbook(twoPillars));
    await db
      .update(sciScore)
      .set({ isPublished: false })
      .where(eq(sciScore.indexScopeId, scopeId));

    await upload(await workbook(twoPillars));

    const [row] = await db
      .select()
      .from(sciScore)
      .where(and(eq(sciScore.indexScopeId, scopeId), isNull(sciScore.supersededAt)));

    // A re-import carries the file's numbers, not a view about whether they
    // belong on the site, so the replacement takes the flag from the row it
    // replaces.
    expect(row.isPublished).toBe(false);
  });

  it('writes nothing at all when one row is wrong', async () => {
    const broken = structuredClone(twoPillars);
    broken[1].metrics[0].status = 'MAYBE';

    const report = await upload(await workbook(broken));

    expect(report.status).toBe('rejected');
    expect(report.acceptedRowCount).toBe(0);
    expect(report.issues).toContainEqual(
      expect.objectContaining({ errorCode: 'INVALID_DATA_STATUS' }),
    );

    expect((await readings()).size).toBe(0);
    expect(
      await db.select().from(sciScore).where(eq(sciScore.indexScopeId, scopeId)),
    ).toEqual([]);
  });

  it('records a rejected attempt so the history is complete', async () => {
    const broken = structuredClone(twoPillars);
    broken[0].title = 'Climate Resilience';

    const report = await upload(await workbook(broken));

    expect(report.status).toBe('rejected');
    expect(report.importId).toBeTruthy();
    expect(report.issues).toContainEqual(
      expect.objectContaining({ errorCode: 'UNKNOWN_PILLAR' }),
    );
  });

  it('still reads a flat CSV, which is the other shape this endpoint takes', async () => {
    // Imported by the workbook above, so the catalogue already holds it.
    await upload(await workbook(twoPillars));

    const csv = Buffer.from(
      'metric_code,raw_value,score\naudit_outcomes.repeat_audit_findings,31,5\n',
      'utf8',
    );

    const report = await upload(csv, 'corrections.csv');

    expect(report.format).toBe('flat');
    expect(report.status).toBe('applied');
    expect(report.scores).toBeNull();
    expect(
      (await readings()).get('audit_outcomes.repeat_audit_findings'),
    ).toMatchObject({
      rawValue: '31.0000',
      score: '5.00',
    });
  });

  it('recomputes the pillar scores and the headline from the readings', async () => {
    await upload(await workbook(twoPillars));

    const stats = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');

    // Audit Outcomes: two metrics at 8, half the pillar weight each, so 8.
    // Procurement: one metric at 6, so 6. Then 8 x 0.6 + 6 x 0.4 = 7.2.
    expect(stats.score).toMatchObject({
      value: 7.2,
      valueOutOf100: 72,
      assessment: 'Moderately Strong',
      source: 'calculated',
    });

    expect(
      stats.pillars?.map((entry) => ({
        code: entry.pillar.code,
        score: entry.score,
        assessment: entry.assessment,
        weightedContribution: entry.weightedContribution,
        dataCompleteness: entry.dataCompleteness,
        source: entry.source,
      })),
    ).toEqual([
      {
        code: 'audit_outcomes',
        score: 8,
        assessment: 'Strong',
        weightedContribution: 48,
        dataCompleteness: 1,
        source: 'calculated',
      },
      {
        code: 'procurement_scm',
        score: 6,
        assessment: 'Moderate',
        weightedContribution: 24,
        dataCompleteness: 1,
        source: 'calculated',
      },
    ]);
  });

  it('moves the pillar and the headline when a reading is corrected in place', async () => {
    await upload(await workbook(twoPillars));

    // Someone fixes one raw value directly, the way a correction arrives
    // between workbook releases. Nothing rewrites the stored score beside it,
    // or sci_pillar_score, or sci_score.
    const [definition] = await db
      .select({ id: metricDefinition.id })
      .from(metricDefinition)
      .where(eq(metricDefinition.code, 'audit_outcomes.repeat_audit_findings'));

    await db
      .update(metricValue)
      .set({ rawValue: '55' })
      .where(
        and(
          eq(metricValue.indexScopeId, scopeId),
          eq(metricValue.reportingPeriodId, periodId),
          eq(metricValue.metricDefinitionId, definition.id),
        ),
      );

    // Last year's figure and the movement worked out against the imported
    // 7.2, the way the stored columns read before the correction.
    await db
      .update(sciScore)
      .set({ previousOverallScore: '5.00', scoreChange: '2.20' })
      .where(eq(sciScore.indexScopeId, scopeId));

    const stats = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');

    // 55 is <= 60 on the ladder, a 4. Audit Outcomes is now (8 + 4) / 2 = 6,
    // so 6 x 0.6 + 6 x 0.4 = 6.
    expect(
      stats.pillars?.[0].metrics.find(
        (m) => m.code === 'audit_outcomes.repeat_audit_findings',
      ),
    ).toMatchObject({ score: 4, assessment: 'Weak' });
    expect(stats.pillars?.[0].score).toBe(6);
    expect(stats.score.value).toBe(6);

    // The band and the movement follow the recalculated figures rather than
    // the ones stored beside the imported 8 and 7.2, both of which were
    // Strong and one of which was a rise of 2.2.
    expect(stats.pillars?.[0].band?.code).toBe('functional');
    expect(stats.score).toMatchObject({
      band: { code: 'functional' },
      previousValue: 5,
      change: 1,
      changePercent: 20,
    });

    // The stored snapshot still says what the file said, which is what makes
    // this worth testing: the response is the arithmetic, not the column.
    const [stored] = await db
      .select({ score: sciPillarScore.score })
      .from(sciPillarScore)
      .where(
        and(
          eq(sciPillarScore.indexScopeId, scopeId),
          eq(sciPillarScore.pillarId, stats.pillars?.[0].pillar.id as string),
        ),
      );

    expect(stored.score).toBe('8.00');
  });

  it('scores a pillar on what was assessed, not on what was asked', async () => {
    const withGap = structuredClone(twoPillars);
    // Half the pillar's weight goes unanswered. The half that was assessed
    // scored 8, so the pillar is an 8 with a completeness of 0.5.
    withGap[0].metrics = [
      { name: 'Audit opinion', raw: 8, unit: 'count', score: 8, weight: 0.5 },
      {
        name: 'Repeat audit findings',
        raw: '',
        unit: '%',
        score: 0,
        weight: 0.5,
        status: 'NOT AVAILABLE',
      },
    ];

    await upload(await workbook(withGap));

    const stats = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');

    expect(stats.pillars?.[0]).toMatchObject({
      score: 8,
      dataCompleteness: 0.5,
      source: 'calculated',
    });
  });

  it('falls back to the stored score for a pillar with no metric weights', async () => {
    // What every scope written by the two older workbook formats looks like:
    // a pillar score with no arithmetic underneath it.
    const [audit] = await db
      .select({ id: pillar.id })
      .from(pillar)
      .where(eq(pillar.code, 'audit_outcomes'));

    await db.insert(sciPillarScore).values({
      indexScopeId: scopeId,
      reportingPeriodId: periodId,
      pillarId: audit.id,
      score: '9.10',
      weightApplied: '1.0000',
      displayOrder: 1,
    });

    await db.insert(sciScore).values({
      indexScopeId: scopeId,
      reportingPeriodId: periodId,
      overallScore: '9.10',
      isPublished: true,
    });

    const stats = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');

    expect(stats.pillars?.[0]).toMatchObject({
      score: 9.1,
      assessment: 'Very Strong',
      source: 'stored',
      metrics: [],
    });
    // The headline is still `calculated`: it was summed from the pillar above,
    // which is a different step from where that pillar's own score came from.
    expect(stats.score).toMatchObject({
      value: 9.1,
      valueOutOf100: 91,
      source: 'calculated',
    });
  });

  it('gives an anonymous caller the same headline as a signed-in one', async () => {
    await upload(await workbook(twoPillars));

    const full = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');
    const preview = await getMunicipalityStats(
      CODE,
      { year: YEAR } as never,
      'preview',
    );

    expect(preview.score).toEqual(full.score);
    // Still no paid detail in the preview, which is the point of the split.
    expect(preview.trend).toBeNull();
    expect(preview.insights).toBeNull();
  });

  it('shows an anonymous caller the teaser pillars, but not the working behind them', async () => {
    // Audit Outcomes is not a teaser pillar and Financial Management is.
    await db.insert(pillar).values({
      code: 'financial_management',
      name: 'Financial Management',
      displayOrder: 3,
    });
    const report = await upload(
      await workbook([
        { ...twoPillars[0], weight: 0.5 },
        {
          tab: '2 Financial Management',
          title: 'Financial Management',
          weight: 0.5,
          score: 7,
          metrics: [{ name: 'Collection rate', raw: 88, unit: '%', score: 7 }],
        },
      ]),
    );
    expect(report.status).toBe('applied');

    const full = await getMunicipalityStats(CODE, { year: YEAR } as never, 'full');
    const preview = await getMunicipalityStats(
      CODE,
      { year: YEAR } as never,
      'preview',
    );

    // Only the teaser pillar, with the same score the signed-in page gives it.
    expect(preview.pillars?.map((entry) => [entry.pillar.code, entry.score])).toEqual(
      full.pillars
        ?.filter((entry) => entry.pillar.code === 'financial_management')
        .map((entry) => [entry.pillar.code, entry.score]),
    );
    expect(preview.pillars).toHaveLength(1);
    expect(full.pillars?.[0].metrics.length).toBeGreaterThan(0);
    expect(full.pillars?.[0].judgement).not.toBeNull();

    // The metrics are the evidence, the prose is an analyst's: neither leaves.
    for (const entry of preview.pillars ?? []) {
      expect(entry.metrics).toEqual([]);
      expect(entry.judgement).toBeNull();
      expect(entry.keyUpdate).toBeNull();
    }
  });
});
