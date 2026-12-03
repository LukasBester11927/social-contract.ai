/**
 * Development seed.
 *
 * Puts enough real data in a fresh database that every public endpoint
 * returns something meaningful: the nine provinces, the scorecard models from
 * both client workbooks, the union of their hundred metrics, and five years
 * of Kouga scores alongside one year of Cape Town.
 *
 * Run with `npm run db:seed`, after `db:migrate`. Idempotent: every write is
 * an upsert on the row's natural key, so running it twice changes nothing and
 * running it after a schema change refreshes what is there.
 *
 * This is not the import. The import is the production path where an analyst
 * uploads a workbook and it is validated; this is a fixture so that a
 * developer who has just cloned the repo sees a working site.
 *
 * No publications. The library used to seed fourteen invented reports with a
 * generated PDF behind each one, and both reading surfaces now say the
 * library is coming soon, so the fixture was furnishing screens nobody can
 * reach with documents nobody wrote. Publication management is the one screen
 * that still lists them, which is exactly where invented titles look real.
 * An existing database keeps whatever the old seed wrote: this run does not
 * delete rows, so clear them yourself or start again with `npm run db:reset`.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ensureBootstrapAdmin } from '../../auth/bootstrap-admin';
import { passwordHasher } from '../../auth/password';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { periodLabel } from '../../periods/period-range';
import { closeDatabase, db } from '../client';
import {
  actionPlan,
  actionPlanItem,
  awardCategory,
  contentPage,
  country,
  entitlement,
  indexScope,
  metricDefinition,
  metricValue,
  municipality,
  municipalityAward,
  municipalityType,
  pillar,
  province,
  reportingPeriod,
  sciPillarScore,
  sciScore,
  scoreBand,
  scopeInsight,
  scorecardModel,
  scorecardModelMetric,
  scorecardModelPillar,
  userMunicipalityAccess,
  users,
} from '../schema';
import { workbooks } from './data/workbooks';
import {
  ACTION_PLANS,
  AWARD_CATEGORIES,
  AWARDS,
  CAPETOWN_PROGRESSION,
  CONTENT_PAGES,
  CONTEXT_INDICATORS,
  CONTEXT_VALUES,
  COUNTRY,
  CURRENT_PERIOD,
  INSIGHTS,
  MUNICIPALITIES,
  MUNICIPALITY_TYPES,
  PERIODS,
  PROVINCES,
  SCORE_BANDS,
  SEED_PASSWORD,
  USERS,
} from './reference';

/**
 * Stop before writing anything if there is no admin to write.
 *
 * @throws Error naming both variables, because they are only ever set
 *   together and a message naming one sends the reader looking for a second
 *   problem that is not there.
 */
function assertBootstrapAdminConfigured(): void {
  const config = env();

  if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) {
    throw new Error(
      'Set ADMIN_EMAIL and ADMIN_PASSWORD in .env: the seed creates the admin account from them, and nothing else can create one',
    );
  }
}

/**
 * Refuse to run anywhere that is not obviously a developer's machine.
 *
 * The seed writes accounts with a published password and overwrites published
 * scores. Pointing it at staging would be a bad afternoon, and the only thing
 * standing between here and there is a connection string in an env file.
 */
function assertLocal(): void {
  const config = env();

  if (config.NODE_ENV === 'production') {
    throw new Error('The seed refuses to run with NODE_ENV=production');
  }

  const host = new URL(config.DATABASE_URL).hostname;
  const local = ['localhost', '127.0.0.1', '::1', 'postgres', 'db'];

  if (!local.includes(host)) {
    throw new Error(
      `The seed refuses to run against ${host}. It is for local development only.`,
    );
  }
}

/** Two decimals, as a string, which is what a `numeric` column wants. */
function money(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toFixed(2);
}

async function main(): Promise<void> {
  assertLocal();
  assertBootstrapAdminConfigured();
  const started = Date.now();

  // ---------------------------------------------------------------------
  // Geography
  // ---------------------------------------------------------------------

  const [za] = await db
    .insert(country)
    .values(COUNTRY)
    .onConflictDoUpdate({ target: country.isoCode, set: { name: COUNTRY.name } })
    .returning({ id: country.id });

  const provinceIds = new Map<string, string>();
  for (const [i, p] of PROVINCES.entries()) {
    const [row] = await db
      .insert(province)
      .values({ ...p, countryId: za.id, displayOrder: i + 1 })
      .onConflictDoUpdate({
        target: province.code,
        set: { name: p.name, displayOrder: i + 1 },
      })
      .returning({ id: province.id });
    provinceIds.set(p.code, row.id);
  }

  const typeIds = new Map<string, string>();
  for (const [i, t] of MUNICIPALITY_TYPES.entries()) {
    const [row] = await db
      .insert(municipalityType)
      .values({ ...t, displayOrder: i + 1 })
      .onConflictDoUpdate({ target: municipalityType.code, set: { name: t.name } })
      .returning({ id: municipalityType.id });
    typeIds.set(t.code, row.id);
  }

  const municipalityIds = new Map<string, string>();
  for (const m of MUNICIPALITIES) {
    const [row] = await db
      .insert(municipality)
      .values({
        demarcationCode: m.demarcationCode,
        name: m.name,
        slug: m.slug,
        provinceId: provinceIds.get(m.province) as string,
        municipalityTypeId: typeIds.get(m.type) as string,
        seatTown: m.seatTown,
        websiteUrl: m.websiteUrl,
        latitude: m.latitude,
        longitude: m.longitude,
        population: m.population,
        householdCount: m.householdCount,
        summary: m.summary,
        isPublished: true,
      })
      .onConflictDoUpdate({
        target: municipality.demarcationCode,
        set: { name: m.name, summary: m.summary, isPublished: true },
      })
      .returning({ id: municipality.id });
    municipalityIds.set(m.demarcationCode, row.id);
  }

  // ---------------------------------------------------------------------
  // Scopes. Every score hangs off one of these, so the national and
  // provincial rows matter as much as the municipal ones: without them the
  // score chart has one line instead of three.
  // ---------------------------------------------------------------------

  const scopeIds = new Map<string, string>();

  const [national] = await db
    .insert(indexScope)
    .values({
      scopeType: 'national',
      countryId: za.id,
      slug: 'south-africa',
      displayName: 'South Africa',
    })
    .onConflictDoUpdate({
      target: indexScope.slug,
      set: { displayName: 'South Africa' },
    })
    .returning({ id: indexScope.id });
  scopeIds.set('national', national.id);

  for (const p of PROVINCES) {
    const [row] = await db
      .insert(indexScope)
      .values({
        scopeType: 'provincial',
        countryId: za.id,
        provinceId: provinceIds.get(p.code) as string,
        slug: p.slug,
        displayName: p.name,
      })
      .onConflictDoUpdate({ target: indexScope.slug, set: { displayName: p.name } })
      .returning({ id: indexScope.id });
    scopeIds.set(`province:${p.code}`, row.id);
  }

  for (const m of MUNICIPALITIES) {
    const [row] = await db
      .insert(indexScope)
      .values({
        scopeType: 'municipal',
        countryId: za.id,
        municipalityId: municipalityIds.get(m.demarcationCode) as string,
        slug: m.slug,
        displayName: m.name,
      })
      .onConflictDoUpdate({ target: indexScope.slug, set: { displayName: m.name } })
      .returning({ id: indexScope.id });
    scopeIds.set(`municipality:${m.demarcationCode}`, row.id);
  }

  // ---------------------------------------------------------------------
  // Periods and bands
  // ---------------------------------------------------------------------

  const periodIds = new Map<string, string>();
  for (const p of PERIODS) {
    const [row] = await db
      .insert(reportingPeriod)
      .values({
        label: periodLabel(p.start, p.end),
        periodStart: p.start,
        periodEnd: p.end,
        isCurrent: p.key === CURRENT_PERIOD,
        isPublished: true,
        publishedAt: new Date(`${p.end}T00:00:00Z`),
      })
      .onConflictDoUpdate({
        target: [reportingPeriod.periodStart, reportingPeriod.periodEnd],
        set: { isPublished: true, isCurrent: p.key === CURRENT_PERIOD },
      })
      .returning({ id: reportingPeriod.id });
    periodIds.set(p.key, row.id);
  }

  const bandIds = new Map<string, string>();
  for (const [i, b] of SCORE_BANDS.entries()) {
    const [row] = await db
      .insert(scoreBand)
      .values({ ...b, displayOrder: i + 1 })
      .onConflictDoUpdate({ target: scoreBand.code, set: { name: b.name } })
      .returning({ id: scoreBand.id });
    bandIds.set(b.code, row.id);
  }

  /** Which band a score falls in. Mirrors what the front end will do. */
  function bandFor(score: number): string {
    const match = SCORE_BANDS.find(
      (b) => score >= Number(b.minScore) && score <= Number(b.maxScore),
    );
    return bandIds.get(match?.code ?? 'at_risk') as string;
  }

  // ---------------------------------------------------------------------
  // The scorecard model
  // ---------------------------------------------------------------------

  const pillarIds = new Map<string, string>();
  for (const p of workbooks.pillars) {
    const [row] = await db
      .insert(pillar)
      .values({
        code: p.code,
        name: p.name,
        description: p.description,
        displayOrder: p.displayOrder,
      })
      .onConflictDoUpdate({
        target: pillar.code,
        set: { name: p.name, description: p.description, displayOrder: p.displayOrder },
      })
      .returning({ id: pillar.id });
    pillarIds.set(p.code, row.id);
  }

  const modelIds = new Map<string, string>();
  for (const key of ['metro', 'local'] as const) {
    const model = workbooks.models[key];
    const [row] = await db
      .insert(scorecardModel)
      .values({
        code: model.code,
        name: model.name,
        municipalityTypeId: typeIds.get(key) as string,
        version: '1.0',
        isActive: true,
      })
      .onConflictDoUpdate({ target: scorecardModel.code, set: { name: model.name } })
      .returning({ id: scorecardModel.id });
    modelIds.set(key, row.id);

    // trg_model_weights_sum is a deferred constraint trigger: it checks at
    // COMMIT that the weights for a model sum to exactly 1. Replacing them one
    // row at a time outside a transaction would trip it halfway through, so
    // the delete and the reinsert happen together.
    await db.transaction(async (tx) => {
      await tx
        .delete(scorecardModelPillar)
        .where(eq(scorecardModelPillar.scorecardModelId, row.id));

      await tx.insert(scorecardModelPillar).values(
        model.pillars.map((mp, i) => ({
          scorecardModelId: row.id,
          pillarId: pillarIds.get(mp.pillar) as string,
          weight: mp.weight.toFixed(4),
          displayOrder: i + 1,
        })),
      );
    });
  }

  // ---------------------------------------------------------------------
  // Metrics: the union of the two workbooks, plus the service tiles
  // ---------------------------------------------------------------------

  const metricIds = new Map<string, string>();

  for (const [i, m] of workbooks.metrics.entries()) {
    // The pillar goes on the catalogue row as well as on the model below.
    // `metric_definition.pillar_id` is what the dashboard groups by, because
    // the SCI workbook states a pillar per sheet and picks no model at all;
    // without it these metrics would be readings with nowhere to appear.
    // Null on the Kouga half, which that workbook groups by theme.
    const metricPillarId = m.pillar ? (pillarIds.get(m.pillar) as string) : null;

    const [row] = await db
      .insert(metricDefinition)
      .values({
        code: m.code,
        name: m.name,
        shortName: m.name.slice(0, 80),
        metricType: 'sci_metric',
        theme: m.theme,
        pillarId: metricPillarId,
        unit: 'score',
        displayOrder: i + 1,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: metricDefinition.code,
        set: {
          name: m.name,
          theme: m.theme,
          pillarId: metricPillarId,
          displayOrder: i + 1,
        },
      })
      .returning({ id: metricDefinition.id });
    metricIds.set(m.code, row.id);

    if (metricPillarId) {
      await db
        .insert(scorecardModelMetric)
        .values({
          scorecardModelId: modelIds.get(m.model) as string,
          metricDefinitionId: row.id,
          pillarId: metricPillarId,
          displayOrder: i + 1,
        })
        .onConflictDoNothing();
    }
  }

  for (const [i, c] of CONTEXT_INDICATORS.entries()) {
    const [row] = await db
      .insert(metricDefinition)
      .values({
        code: c.code,
        name: c.name,
        // Not an SCI metric, so the 0 to 10 scale check does not apply and the
        // stats endpoint picks it up as a service delivery tile.
        metricType: 'context_indicator',
        unit: c.unit,
        scaleMin: '0',
        scaleMax: '100',
        decimalPlaces: 1,
        iconKey: c.icon,
        displayOrder: i + 1,
        isActive: true,
      })
      .onConflictDoUpdate({ target: metricDefinition.code, set: { name: c.name } })
      .returning({ id: metricDefinition.id });
    metricIds.set(c.code, row.id);
  }

  // ---------------------------------------------------------------------
  // Scores
  // ---------------------------------------------------------------------

  /** Upsert one SCI row on its (scope, period) grain. */
  async function putScore(
    scopeId: string,
    periodId: string,
    overall: number,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await db
      .insert(sciScore)
      .values({
        indexScopeId: scopeId,
        reportingPeriodId: periodId,
        overallScore: money(overall) as string,
        scoreBandId: bandFor(overall),
        isPublished: true,
        ...extra,
      })
      .onConflictDoUpdate({
        target: [sciScore.indexScopeId, sciScore.reportingPeriodId],
        targetWhere: isNull(sciScore.supersededAt),
        set: {
          overallScore: money(overall) as string,
          scoreBandId: bandFor(overall),
          isPublished: true,
          ...extra,
        },
      });
  }

  const kougaScope = scopeIds.get('municipality:EC108') as string;
  const cptScope = scopeIds.get('municipality:CPT') as string;
  const header = workbooks.kouga.header as Record<string, string>;

  // Kouga: five years from the progression sheet, so the trend chart has a
  // real line rather than a single point.
  let previous: number | null = null;
  for (const year of workbooks.kouga.progression) {
    const periodId = periodIds.get(year.year) as string;
    const isLatest = year.year === CURRENT_PERIOD;

    await putScore(kougaScope, periodId, year.overall, {
      scorecardModelId: modelIds.get('local'),
      classification: isLatest ? header['Classification'] : year.audit,
      basis: isLatest ? 'actual' : 'backcast',
      previousOverallScore: money(previous),
      scoreChange: previous === null ? null : money(year.overall - previous),
      reportDate: PERIODS.find((p) => p.key === year.year)?.end,
      riskPosture: isLatest ? header['Risk posture'] : null,
      primaryUpgradeDriver: isLatest ? header['Primary upgrade driver'] : year.signal,
      primaryRiskDiscount: isLatest ? header['Primary risk discount'] : null,
      evidenceBase: isLatest ? header['Evidence base'] : null,
      movementInterpretation: year.signal,
      // Cape Town edges Kouga by 0.01 this period (8.13 to 8.12), and each
      // sits alone in its own seeded province, so the true rank in a
      // two-municipality register is exactly this, not a placeholder. The
      // margin is thin enough that a change to the metro weights can flip it.
      nationalRank: isLatest ? 2 : null,
      provincialRank: isLatest ? 1 : null,
      nationalCohortSize: isLatest ? 2 : null,
    });

    for (const [i, [code, score]] of Object.entries(year.pillars).entries()) {
      await db
        .insert(sciPillarScore)
        .values({
          indexScopeId: kougaScope,
          reportingPeriodId: periodId,
          pillarId: pillarIds.get(code) as string,
          score: money(score as number) as string,
          scoreBandId: bandFor(score as number),
          basis: isLatest ? 'actual' : 'backcast',
          judgement: isLatest
            ? (workbooks.kouga.pillars.find((p) => p.pillar === code)?.judgement ??
              null)
            : null,
          displayOrder: i + 1,
        })
        .onConflictDoUpdate({
          target: [
            sciPillarScore.indexScopeId,
            sciPillarScore.reportingPeriodId,
            sciPillarScore.pillarId,
          ],
          targetWhere: isNull(sciPillarScore.supersededAt),
          set: { score: money(score as number) as string, displayOrder: i + 1 },
        });
    }

    previous = year.overall;
  }

  const currentPeriodId = periodIds.get(CURRENT_PERIOD) as string;

  // Cape Town: the same five years, the last of them from the scoring model
  // sheet and the four before it from CAPETOWN_PROGRESSION, which is the one
  // invented thing in this seed and says so. The metro workbook covers a
  // single year, so without them the metro dashboard draws one point on a
  // chart built to show a line.
  const metroWeights = new Map(
    workbooks.capetown.pillars.map((p) => [p.pillar, p.weight]),
  );
  const metroJudgements = new Map(
    workbooks.capetown.pillars.map((p) => [p.pillar, p.judgement]),
  );

  const capetownYears = [
    ...CAPETOWN_PROGRESSION,
    {
      year: CURRENT_PERIOD,
      classification: 'High-capacity with watchpoints',
      signal: null,
      // Read off the workbook rather than restated, so the real year has one
      // source and the estimated ones cannot quietly overwrite it. Key order
      // is the workbook's, which is what the display order below counts on.
      pillars: Object.fromEntries(
        workbooks.capetown.pillars.map((p) => [p.pillar, p.score]),
      ),
    },
  ];

  let cptPrevious: number | null = null;
  for (const year of capetownYears) {
    const periodId = periodIds.get(year.year) as string;
    const isLatest = year.year === CURRENT_PERIOD;

    // Derived, never stated. A headline typed in beside the pillars it is
    // supposed to summarise is one edit away from disagreeing with them, and
    // the metro model's weights already live in the workbook.
    const overall = Number(
      Object.entries(year.pillars)
        .reduce(
          (total, [code, score]) => total + score * (metroWeights.get(code) ?? 0),
          0,
        )
        .toFixed(2),
    );

    await putScore(cptScope, periodId, overall, {
      scorecardModelId: modelIds.get('metro'),
      classification: year.classification,
      basis: isLatest ? 'actual' : 'estimate',
      previousOverallScore: money(cptPrevious),
      scoreChange: cptPrevious === null ? null : money(overall - cptPrevious),
      reportDate: PERIODS.find((p) => p.key === year.year)?.end,
      executiveJudgement: isLatest
        ? 'Strong institutional capacity and investor readiness, held back by spatial equity and the Cape Flats delivery gap.'
        : null,
      movementInterpretation: year.signal,
      // Cape Town takes 2024/25 by 0.01, and each municipality sits alone in
      // its own seeded province, so first nationally and first provincially
      // is the true answer for this period rather than a placeholder. The
      // earlier years carry no rank, the same as Kouga's do: a rank is a
      // published position and these were never published.
      nationalRank: isLatest ? 1 : null,
      provincialRank: isLatest ? 1 : null,
      nationalCohortSize: isLatest ? 2 : null,
    });

    for (const [i, [code, score]] of Object.entries(year.pillars).entries()) {
      const weight = metroWeights.get(code) ?? 0;

      await db
        .insert(sciPillarScore)
        .values({
          indexScopeId: cptScope,
          reportingPeriodId: periodId,
          pillarId: pillarIds.get(code) as string,
          score: money(score) as string,
          weightApplied: weight.toFixed(4),
          weightedScore: (score * weight).toFixed(4),
          scoreBandId: bandFor(score),
          basis: isLatest ? 'actual' : 'estimate',
          // The workbook's judgements are about 2024/25. Putting them on an
          // estimated year would be the one thing here that reads as the
          // client's own words about a year they never assessed.
          judgement: isLatest ? (metroJudgements.get(code) ?? null) : null,
          displayOrder: i + 1,
        })
        .onConflictDoUpdate({
          target: [
            sciPillarScore.indexScopeId,
            sciPillarScore.reportingPeriodId,
            sciPillarScore.pillarId,
          ],
          targetWhere: isNull(sciPillarScore.supersededAt),
          set: {
            score: money(score) as string,
            weightApplied: weight.toFixed(4),
            weightedScore: (score * weight).toFixed(4),
            scoreBandId: bandFor(score),
            judgement: isLatest ? (metroJudgements.get(code) ?? null) : null,
            displayOrder: i + 1,
          },
        });
    }

    cptPrevious = overall;
  }

  // ---------------------------------------------------------------------
  // Metric values
  // ---------------------------------------------------------------------

  async function putMetric(
    scopeId: string,
    code: string,
    score: number | null,
    raw: number | null,
    evidence: string | null,
    interpretation: string | null,
    source: string | null,
  ): Promise<void> {
    const id = metricIds.get(code);
    if (!id) return;

    await db
      .insert(metricValue)
      .values({
        indexScopeId: scopeId,
        metricDefinitionId: id,
        reportingPeriodId: currentPeriodId,
        score: money(score),
        rawValue: raw === null ? null : raw.toFixed(4),
        evidenceText: evidence,
        interpretation,
        sourceReference: source,
        dataStatus: score === null && raw === null ? 'not_available' : 'reported',
      })
      .onConflictDoUpdate({
        target: [
          metricValue.indexScopeId,
          metricValue.metricDefinitionId,
          metricValue.reportingPeriodId,
        ],
        targetWhere: isNull(metricValue.supersededAt),
        set: { score: money(score), evidenceText: evidence },
      });
  }

  for (const m of workbooks.kouga.metrics) {
    await putMetric(kougaScope, m.code, m.score, null, m.evidence, null, null);
  }

  for (const m of workbooks.capetown.metrics) {
    await putMetric(cptScope, m.code, m.score, m.raw, m.evidence, m.interp, m.source);
  }

  for (const [code, values] of Object.entries(CONTEXT_VALUES)) {
    const scopeId = scopeIds.get(`municipality:${code}`) as string;
    for (const [metricCode, value] of Object.entries(values)) {
      await putMetric(scopeId, metricCode, null, value, null, null, 'Census 2022');
    }
  }

  // ---------------------------------------------------------------------
  // Action plans
  // ---------------------------------------------------------------------

  for (const plan of ACTION_PLANS) {
    const scopeId = scopeIds.get(`municipality:${plan.municipality}`) as string;
    const metricDefinitionId = metricIds.get(plan.metricCode);
    if (!metricDefinitionId) continue;

    const [row] = await db
      .insert(actionPlan)
      .values({
        indexScopeId: scopeId,
        metricDefinitionId,
        reportingPeriodId: currentPeriodId,
        targetScoreDelta: money(plan.targetScoreDelta),
        targetSciLabel: plan.targetSciLabel,
        summary: plan.summary,
      })
      .onConflictDoUpdate({
        target: [
          actionPlan.indexScopeId,
          actionPlan.metricDefinitionId,
          actionPlan.reportingPeriodId,
        ],
        set: {
          targetScoreDelta: money(plan.targetScoreDelta),
          targetSciLabel: plan.targetSciLabel,
          summary: plan.summary,
          updatedAt: new Date(),
        },
      })
      .returning({ id: actionPlan.id });

    for (const [i, step] of plan.steps.entries()) {
      await db
        .insert(actionPlanItem)
        .values({
          actionPlanId: row.id,
          sequenceNumber: i + 1,
          heading: step.heading,
          body: step.body,
          theme: step.theme,
        })
        .onConflictDoUpdate({
          target: [actionPlanItem.actionPlanId, actionPlanItem.sequenceNumber],
          set: { heading: step.heading, body: step.body, theme: step.theme },
        });
    }
  }

  // ---------------------------------------------------------------------
  // Key insights
  // ---------------------------------------------------------------------

  for (const entry of INSIGHTS) {
    const scopeId = scopeIds.get(`municipality:${entry.municipality}`) as string;

    for (const [i, item] of entry.items.entries()) {
      await db
        .insert(scopeInsight)
        .values({
          indexScopeId: scopeId,
          reportingPeriodId: currentPeriodId,
          insightType: item.insightType,
          displayOrder: i + 1,
          body: item.body,
        })
        .onConflictDoUpdate({
          target: [
            scopeInsight.indexScopeId,
            scopeInsight.reportingPeriodId,
            scopeInsight.insightType,
            scopeInsight.displayOrder,
          ],
          set: { body: item.body },
        });
    }
  }

  // ---------------------------------------------------------------------
  // Provincial and national rollups
  //
  // Averages of the municipalities we hold, marked `estimate` so nobody
  // mistakes them for the client's own assessment. With two municipalities
  // they are crude, and that is the honest state of the data today. What they
  // do give us is three lines on the score chart and a non-null provincial
  // average on the metric gauges.
  // ---------------------------------------------------------------------

  for (const period of PERIODS) {
    const periodId = periodIds.get(period.key) as string;

    const municipal = await db
      .select({
        provinceId: municipality.provinceId,
        score: sciScore.overallScore,
      })
      .from(sciScore)
      .innerJoin(
        indexScope,
        and(
          eq(indexScope.id, sciScore.indexScopeId),
          eq(indexScope.scopeType, 'municipal'),
        ),
      )
      .innerJoin(municipality, eq(municipality.id, indexScope.municipalityId))
      .where(eq(sciScore.reportingPeriodId, periodId));

    if (municipal.length === 0) continue;

    const mean = (values: number[]) =>
      Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));

    const byProvince = new Map<string, number[]>();
    for (const row of municipal) {
      const list = byProvince.get(row.provinceId) ?? [];
      list.push(Number(row.score));
      byProvince.set(row.provinceId, list);
    }

    for (const prov of PROVINCES) {
      const scores = byProvince.get(provinceIds.get(prov.code) as string);
      if (!scores?.length) continue;

      await putScore(
        scopeIds.get(`province:${prov.code}`) as string,
        periodId,
        mean(scores),
        {
          basis: 'estimate',
          methodNote: 'Mean of the seeded municipalities in this province.',
        },
      );
    }

    await putScore(
      scopeIds.get('national') as string,
      periodId,
      mean(municipal.map((row) => Number(row.score))),
      { basis: 'estimate', methodNote: 'Mean of every seeded municipality.' },
    );
  }

  // ---------------------------------------------------------------------
  // Editorial pages and development accounts
  // ---------------------------------------------------------------------

  for (const page of CONTENT_PAGES) {
    // Pages with no blocks of their own get a one-line stand-in. The legal
    // pages carry real headings; Services and About are rendered by hand-built
    // components today and read nothing from this column.
    const body = {
      blocks: page.blocks ?? [
        { type: 'paragraph', text: `${page.title} copy goes here.` },
      ],
    };

    await db
      .insert(contentPage)
      .values({
        slug: page.slug,
        title: page.title,
        pageType: page.pageType,
        body,
        metaTitle: page.title,
        showInNav: page.showInNav,
        navLabel: page.navLabel,
        navOrder: page.navOrder,
        status: 'published',
        publishedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: contentPage.slug,
        set: {
          title: page.title,
          body,
          status: 'published',
          publishedAt: new Date(),
        },
      });
  }

  // ---------------------------------------------------------------------
  // Awards. Written down rather than derived from the scores, which is what
  // the schema is for: last year's winners stay put when this year's numbers
  // land.
  // ---------------------------------------------------------------------

  const awardCategoryIds = new Map<string, string>();
  for (const [i, category] of AWARD_CATEGORIES.entries()) {
    const [row] = await db
      .insert(awardCategory)
      .values({ ...category, displayOrder: i + 1 })
      .onConflictDoUpdate({
        target: awardCategory.code,
        set: { name: category.name, description: category.description },
      })
      .returning({ id: awardCategory.id });
    awardCategoryIds.set(category.code, row.id);
  }

  // Replaced wholesale rather than upserted. uq_municipality_award_placement
  // coalesces a null province so that national awards are constrained too, and
  // Drizzle's `onConflictDoUpdate` cannot express an expression as part of a
  // conflict target. Since this only ever runs against a local database, the
  // simpler thing is to clear the period and write it again.
  await db.transaction(async (tx) => {
    await tx
      .delete(municipalityAward)
      .where(eq(municipalityAward.reportingPeriodId, currentPeriodId));

    await tx.insert(municipalityAward).values(
      AWARDS.map((award) => ({
        awardCategoryId: awardCategoryIds.get(award.category) as string,
        municipalityId: municipalityIds.get(award.municipality) as string,
        reportingPeriodId: currentPeriodId,
        provinceId: award.province
          ? (provinceIds.get(`ZA-${award.province}`) as string)
          : null,
        placement: 1,
        citation: award.citation,
        isPublished: true,
      })),
    );
  });

  const passwordHash = await passwordHasher.hash(SEED_PASSWORD);
  for (const user of USERS) {
    await db
      .insert(users)
      .values({ ...user, passwordHash, emailVerifiedAt: new Date() })
      .onConflictDoNothing();
  }

  // ---------------------------------------------------------------------
  // Municipal access
  // ---------------------------------------------------------------------
  //
  // Assigns both seeded non-admin accounts every seeded municipality, which
  // is what makes their dashboards show anything: access is per account now
  // and a user with no rows here sees an empty picker. The admin gets none
  // and needs none, reaching every municipality by role.
  //
  // `onConflictDoNothing` against `uq_user_municipality_access`, so re-running
  // the seed is a no-op rather than a duplicate-key failure.
  const seededAccessUserIds = await db
    .select({ id: users.id })
    .from(users)
    .where(
      inArray(
        users.email,
        USERS.map((u) => u.email),
      ),
    );

  for (const { id: userId } of seededAccessUserIds) {
    await db
      .insert(userMunicipalityAccess)
      .values(
        MUNICIPALITIES.map((m) => ({
          userId,
          municipalityId: municipalityIds.get(m.demarcationCode) as string,
        })),
      )
      .onConflictDoNothing();
  }

  // ---------------------------------------------------------------------
  // Municipal entitlements
  // ---------------------------------------------------------------------
  //
  // Grants both seeded non-admin accounts every seeded municipality.
  //
  // Nothing reads these rows. The dashboard gate is
  // `user_municipality_access` above, written by the admin user directory;
  // this table is the commerce record and gates publication downloads. They
  // stay because they are the only fixture for a granted municipal
  // entitlement. Do not read their presence as the dashboard needing them.
  //
  // `entitlement` has no unique index on (user, scope) to upsert against
  // (a user can legitimately hold two entitlements to the same scope across
  // a revoke-and-regrant), so idempotency here is a check before the insert
  // rather than `onConflictDoNothing`: re-running the seed must not pile up
  // a second active grant every time.
  const seededUserIds = await db
    .select({ id: users.id })
    .from(users)
    .where(
      inArray(
        users.email,
        USERS.map((u) => u.email),
      ),
    );

  for (const { id: userId } of seededUserIds) {
    for (const m of MUNICIPALITIES) {
      const scopeId = scopeIds.get(`municipality:${m.demarcationCode}`) as string;

      const [existing] = await db
        .select({ id: entitlement.id })
        .from(entitlement)
        .where(
          and(
            eq(entitlement.userId, userId),
            eq(entitlement.indexScopeId, scopeId),
            isNull(entitlement.revokedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        await db
          .insert(entitlement)
          .values({ userId, indexScopeId: scopeId, source: 'grant' });
      }
    }
  }

  // The admin comes from the environment, through the same function the API
  // runs at startup. It is the only account that can invite anybody, so where
  // its password lives is worth being deliberate about: `.env`, which is not
  // committed, rather than `reference.ts`, which is. `main` refuses to start
  // without it, so by here the pair is known to be set.
  await ensureBootstrapAdmin();

  const counts = await db.execute(sql`
    select
      (select count(*) from municipality)      as municipalities,
      (select count(*) from index_scope)       as scopes,
      (select count(*) from metric_definition) as metrics,
      (select count(*) from sci_score)         as scores,
      (select count(*) from sci_pillar_score)  as pillar_scores,
      (select count(*) from metric_value)      as metric_values,
      (select count(*) from municipality_award) as awards,
      (select count(*) from action_plan)       as action_plans,
      (select count(*) from scope_insight)     as insights
  `);

  logger.info({ ms: Date.now() - started, ...counts.rows[0] }, 'Seed complete');
}

main()
  .then(() => closeDatabase())
  .then(() => process.exit(0))
  .catch(async (error) => {
    logger.error({ err: error }, 'Seed failed');
    await closeDatabase().catch(() => undefined);
    process.exit(1);
  });
