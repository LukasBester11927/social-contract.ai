import type { MetricImportScores } from '@social-contracts/shared/api-types';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/client';
import {
  metricDefinition,
  metricValue,
  municipality,
  pillar,
  sciPillarScore,
  sciScore,
} from '../db/schema';
import type { MunicipalityPeriodTarget } from '../municipalities/resolve-target';
import { bandFor, loadBands, type ScoreBandRange } from '../municipalities/score-bands';
import type {
  PillarEntry,
  ValidatedProfile,
  ValidatedSciWorkbook,
  ValidatedWorkbookMetric,
  ValidatedWorkbookPillar,
} from './sci-workbook.validate';
import { lockScope, supersedeOverlapping, type SupersededPeriod } from './supersede';

/** The pillars an SCI workbook can be matched against. */
export async function loadPillars(): Promise<PillarEntry[]> {
  return db
    .select({ id: pillar.id, code: pillar.code, name: pillar.name })
    .from(pillar)
    .where(eq(pillar.isActive, true));
}

/**
 * Put every metric the workbook names into the catalogue.
 *
 * The workbook is the methodology, and the metric list is part of it: there
 * is no other path by which these eighty definitions could exist, so an admin
 * uploading the file is asserting the catalogue as well as the readings. The
 * alternative, rejecting every row as an unknown metric until somebody hand
 * writes the catalogue to match, means the first upload of a new pillar can
 * never succeed.
 *
 * Only the descriptive columns are overwritten. `is_active` is left alone so
 * that retiring a metric survives the next upload of a workbook that still
 * lists it, and `metric_type` is left at its default so a metric cannot be
 * turned into a context indicator, or back, by an import.
 *
 * @returns The definition id for each metric code.
 */
async function upsertDefinitions(
  tx: Tx,
  pillars: ValidatedWorkbookPillar[],
  pillarIds: Map<string, string>,
): Promise<Map<string, string>> {
  const rows = pillars.flatMap((p) =>
    p.metrics.map((metric) => ({
      code: metric.code,
      name: metric.name.slice(0, 250),
      pillarId: pillarIds.get(p.pillarCode) ?? null,
      unit: metric.unit,
      unitLabel: metric.unitLabel?.slice(0, 120) ?? null,
      direction: metric.direction,
      // Every SCI metric is scored out of ten on the sheet, which is what
      // chk_metric_definition_sci_scale insists on for this metric type.
      scaleMin: '0',
      scaleMax: '10',
      displayOrder: metric.displayOrder,
      sourceReference: metric.sourceReference,
      methodologyNote: metric.weightRationale,
    })),
  );

  if (rows.length === 0) {
    return new Map();
  }

  const written = await tx
    .insert(metricDefinition)
    .values(rows)
    .onConflictDoUpdate({
      target: metricDefinition.code,
      set: {
        name: sql`excluded.name`,
        pillarId: sql`excluded.pillar_id`,
        unit: sql`excluded.unit`,
        unitLabel: sql`excluded.unit_label`,
        direction: sql`excluded.direction`,
        displayOrder: sql`excluded.display_order`,
        sourceReference: sql`excluded.source_reference`,
        methodologyNote: sql`excluded.methodology_note`,
      },
    })
    .returning({ id: metricDefinition.id, code: metricDefinition.code });

  return new Map(written.map((row) => [row.code, row.id]));
}

/**
 * What the rows being replaced for these exact dates carried that the
 * workbook does not.
 *
 * An upload writes new rows rather than updating the old ones, so anything
 * the file has no column for would otherwise be lost on every re-upload:
 * prose an analyst wrote on the evidence screen, the narrative under the
 * headline, and whether an admin has withdrawn the score. These used to
 * survive by being left out of the upsert's update list, and are carried
 * across for the same reason.
 *
 * Only the target period's own rows are read. A row from a merely
 * overlapping period describes different dates, and carrying its prose onto
 * this one would attach a judgement to numbers it was never written about.
 */
interface Predecessors {
  readings: Map<string, CarriedReading>;
  pillarBasis: Map<string, string>;
  score: CarriedScore | null;
}

/** The columns of a reading the workbook has none for. */
interface CarriedReading {
  evidenceText: string | null;
  interpretation: string | null;
  basis: string;
}

/** The columns of a headline the workbook has none for. */
type CarriedScore = Pick<
  typeof sciScore.$inferSelect,
  | 'scorecardModelId'
  | 'classification'
  | 'basis'
  | 'nationalRank'
  | 'provincialRank'
  | 'typeRank'
  | 'nationalCohortSize'
  | 'previousOverallScore'
  | 'scoreChange'
  | 'riskPosture'
  | 'primaryUpgradeDriver'
  | 'primaryRiskDiscount'
  | 'evidenceBase'
  | 'executiveJudgement'
  | 'movementInterpretation'
  | 'methodNote'
  | 'isPublished'
>;

/** Read the {@link Predecessors} before `supersedeOverlapping` stamps them. */
async function loadPredecessors(
  tx: Tx,
  target: MunicipalityPeriodTarget,
): Promise<Predecessors> {
  const readings = await tx
    .select({
      metricDefinitionId: metricValue.metricDefinitionId,
      evidenceText: metricValue.evidenceText,
      interpretation: metricValue.interpretation,
      basis: metricValue.basis,
    })
    .from(metricValue)
    .where(
      and(
        eq(metricValue.indexScopeId, target.scopeId),
        eq(metricValue.reportingPeriodId, target.period.id),
        isNull(metricValue.supersededAt),
      ),
    );

  const pillarRows = await tx
    .select({ pillarId: sciPillarScore.pillarId, basis: sciPillarScore.basis })
    .from(sciPillarScore)
    .where(
      and(
        eq(sciPillarScore.indexScopeId, target.scopeId),
        eq(sciPillarScore.reportingPeriodId, target.period.id),
        isNull(sciPillarScore.supersededAt),
      ),
    );

  const [score] = await tx
    .select({
      scorecardModelId: sciScore.scorecardModelId,
      classification: sciScore.classification,
      basis: sciScore.basis,
      nationalRank: sciScore.nationalRank,
      provincialRank: sciScore.provincialRank,
      typeRank: sciScore.typeRank,
      nationalCohortSize: sciScore.nationalCohortSize,
      previousOverallScore: sciScore.previousOverallScore,
      scoreChange: sciScore.scoreChange,
      riskPosture: sciScore.riskPosture,
      primaryUpgradeDriver: sciScore.primaryUpgradeDriver,
      primaryRiskDiscount: sciScore.primaryRiskDiscount,
      evidenceBase: sciScore.evidenceBase,
      executiveJudgement: sciScore.executiveJudgement,
      movementInterpretation: sciScore.movementInterpretation,
      methodNote: sciScore.methodNote,
      isPublished: sciScore.isPublished,
    })
    .from(sciScore)
    .where(
      and(
        eq(sciScore.indexScopeId, target.scopeId),
        eq(sciScore.reportingPeriodId, target.period.id),
        isNull(sciScore.supersededAt),
      ),
    )
    .limit(1);

  return {
    readings: new Map(
      readings.map(({ metricDefinitionId, ...kept }) => [metricDefinitionId, kept]),
    ),
    pillarBasis: new Map(pillarRows.map((row) => [row.pillarId, row.basis])),
    score: score ?? null,
  };
}

/** One metric row in the shape `metric_value` takes. */
function toMetricValue(
  metric: ValidatedWorkbookMetric,
  definitionId: string,
  target: MunicipalityPeriodTarget,
  importId: string,
  predecessor: CarriedReading | undefined,
) {
  return {
    ...predecessor,
    indexScopeId: target.scopeId,
    metricDefinitionId: definitionId,
    reportingPeriodId: target.period.id,
    score: metric.score,
    scoringRule: metric.scoringRule,
    rawValue: metric.rawValue,
    rawValueText: metric.rawValueText,
    assessment: metric.assessment,
    weightWithinPillar: metric.weightWithinPillar,
    effectiveWeight: metric.effectiveWeight,
    scoreNote: metric.scoreNote,
    evidenceReference: metric.evidenceReference,
    methodologyVersion: metric.methodologyVersion,
    weightRationale: metric.weightRationale,
    isCogtaPriority: metric.isCogtaPriority,
    sourceReference: metric.sourceReference,
    dataStatus: metric.dataStatus,
    sourceImportId: importId,
  };
}

/**
 * Write the readings.
 *
 * Plain inserts: whatever was current for these dates has already been
 * stamped superseded, so every column comes from this file, including back to
 * null. A metric the second workbook no longer states a raw value for is no
 * longer claiming one, and a metric it no longer lists has no current reading
 * at all.
 *
 * `evidence_text`, `interpretation` and `basis` are the exception, carried
 * from the reading being replaced. The workbook has no column for any of
 * them, and dropping them would throw away prose an analyst wrote on the
 * evidence screen because somebody re-uploaded the scores.
 */
async function writeMetricValues(
  tx: Tx,
  pillars: ValidatedWorkbookPillar[],
  definitionIds: Map<string, string>,
  target: MunicipalityPeriodTarget,
  importId: string,
  predecessors: Predecessors['readings'],
): Promise<number> {
  const rows = pillars.flatMap((p) =>
    p.metrics.flatMap((metric) => {
      const definitionId = definitionIds.get(metric.code);

      return definitionId
        ? [
            toMetricValue(
              metric,
              definitionId,
              target,
              importId,
              predecessors.get(definitionId),
            ),
          ]
        : [];
    }),
  );

  if (rows.length === 0) {
    return 0;
  }

  await tx.insert(metricValue).values(rows);

  return rows.length;
}

/**
 * Write the pillar breakdown.
 *
 * A pillar the file does not carry has no current score afterwards, the
 * previous one having been superseded with the rest. Only `basis` is carried
 * from the row being replaced, being the one column the file has none for.
 */
async function writePillarScores(
  tx: Tx,
  pillars: ValidatedWorkbookPillar[],
  bands: ScoreBandRange[],
  target: MunicipalityPeriodTarget,
  importId: string,
  predecessorBasis: Predecessors['pillarBasis'],
): Promise<void> {
  if (pillars.length === 0) {
    return;
  }

  await tx.insert(sciPillarScore).values(
    pillars.map((p) => ({
      indexScopeId: target.scopeId,
      reportingPeriodId: target.period.id,
      pillarId: p.pillarId,
      score: p.score,
      weightApplied: p.weight,
      weightedScore: p.weightedScore,
      dataCompleteness: p.dataCompleteness,
      scoreBandId: bandFor(Number(p.score), bands)?.id ?? null,
      judgement: p.judgement,
      keyUpdate: p.keyUpdate,
      displayOrder: p.displayOrder,
      basis: predecessorBasis.get(p.pillarId),
      sourceImportId: importId,
    })),
  );
}

/**
 * Write the headline score.
 *
 * Published, unless the score it replaces for the same dates was withdrawn.
 *
 * Publishing on insert because the upload is the decision. This used to
 * insert a draft, on the reasoning that releasing a score is a separate act
 * somebody performs, and that is a fair rule; the trouble was that nothing in
 * the API performed it. Six read paths gate on `is_published`, so an imported
 * municipality carried a headline that nothing could ever show.
 *
 * What made it worse is that `sci_pillar_score` has no such flag, so the
 * pillar scores appeared the moment they were written. The dashboard drew
 * eight pillars and a blank headline, which is a worse answer than either
 * publishing or withholding the lot.
 *
 * Nothing is exposed by this that was not already. `municipality.is_published`
 * is the gate on a municipality reaching the public register at all, and it
 * defaults to false, so a score published here is visible to the admin who
 * uploaded it and to nobody else until they publish the municipality too.
 *
 * The flag is carried from the predecessor, which is the half of the
 * original rule that always worked: a re-import carries the file's numbers,
 * not a view about whether they should be on the site, so it must not
 * overturn an admin who has withdrawn a score. A predecessor for different,
 * overlapping dates does not count, being another report.
 *
 * `report_date` is the summary sheet's "Last update", or the day of the
 * import when the sheet states none, and a re-import replaces it. It used to
 * be written by nothing but the seed, so every uploaded workbook reached the
 * dashboard as "Not yet reported" beside a score it had just reported.
 *
 * `previous_overall_score`, `score_change` and the narrative are carried from
 * the predecessor, as they used to survive the upsert. The workbook covers
 * one period and says nothing about the one before it, so computing a
 * movement here would mean inventing the comparison.
 */
async function writeOverallScore(
  tx: Tx,
  overallScore: string,
  reportDate: string | null,
  bands: ScoreBandRange[],
  target: MunicipalityPeriodTarget,
  importId: string,
  predecessor: CarriedScore | null,
): Promise<void> {
  await tx.insert(sciScore).values({
    ...predecessor,
    indexScopeId: target.scopeId,
    reportingPeriodId: target.period.id,
    overallScore,
    scoreBandId: bandFor(Number(overallScore), bands)?.id ?? null,
    reportDate: reportDate ?? sql`current_date`,
    isPublished: predecessor?.isPublished ?? true,
    sourceImportId: importId,
  });
}

/**
 * Update the register from the workbook's profile block.
 *
 * Only the fields the file actually states. A workbook exported without a
 * profile block, or with a population cell nobody filled in, leaves the
 * register as it was rather than blanking a figure somebody looked up; where
 * the file does state one it wins, because it is the more recent assertion.
 *
 * The name and the province are never touched. The register owns which
 * municipality a demarcation code names, and the workbook's own title is a
 * label on a report: the prototype's says "Municipality X".
 */
async function writeProfile(
  tx: Tx,
  profile: ValidatedProfile,
  municipalityId: string,
): Promise<void> {
  const changes: Record<string, unknown> = {};

  if (profile.population !== null) {
    changes.population = profile.population;
  }
  if (profile.gdpRand !== null) {
    changes.gdpRand = profile.gdpRand;
  }
  if (profile.coreEconomicSectors !== null) {
    changes.coreEconomicSectors = profile.coreEconomicSectors;
  }
  if (profile.websiteUrl !== null) {
    changes.websiteUrl = profile.websiteUrl;
  }

  if (Object.keys(changes).length === 0) {
    return;
  }

  await tx.update(municipality).set(changes).where(eq(municipality.id, municipalityId));
}

/**
 * Apply a validated SCI workbook inside an open transaction.
 *
 * Everything an accepted workbook writes, in the order the foreign keys
 * require: the catalogue first, then the readings that reference it, then the
 * pillar scores and the headline. Before any of those, whatever this scope
 * had for an overlapping period is superseded, which is also what retires a
 * reading for a metric the new workbook no longer lists.
 *
 * @param importId The `dataset_import` row this is recorded against, already
 *   written by the caller so a rejected file still leaves a record.
 * @returns What was written, for the response and for
 *   `dataset_import.accepted_row_count`.
 */
export async function applySciWorkbook(
  tx: Tx,
  workbook: ValidatedSciWorkbook,
  target: MunicipalityPeriodTarget,
  importId: string,
  pillars: PillarEntry[],
): Promise<{
  acceptedRowCount: number;
  scores: MetricImportScores;
  superseded: SupersededPeriod[];
}> {
  const bands = await loadBands();
  const pillarIds = new Map(pillars.map((p) => [p.code, p.id]));
  const namesByCode = new Map(pillars.map((p) => [p.code, p.name]));

  const definitionIds = await upsertDefinitions(tx, workbook.pillars, pillarIds);
  await lockScope(tx, target.scopeId);
  const predecessors = await loadPredecessors(tx, target);
  const superseded = await supersedeOverlapping(tx, target, importId, 'workbook');

  const acceptedRowCount = await writeMetricValues(
    tx,
    workbook.pillars,
    definitionIds,
    target,
    importId,
    predecessors.readings,
  );

  await writePillarScores(
    tx,
    workbook.pillars,
    bands,
    target,
    importId,
    predecessors.pillarBasis,
  );

  if (workbook.overallScore !== null) {
    await writeOverallScore(
      tx,
      workbook.overallScore,
      workbook.profile.reportDate,
      bands,
      target,
      importId,
      predecessors.score,
    );
  }

  await writeProfile(tx, workbook.profile, target.municipalityId);

  return {
    acceptedRowCount,
    superseded,
    scores: {
      overallScore:
        workbook.overallScore === null ? null : Number(workbook.overallScore),
      pillars: workbook.pillars.map((p) => ({
        code: p.pillarCode,
        name: namesByCode.get(p.pillarCode) ?? p.pillarCode,
        score: Number(p.score),
        weightApplied: p.weight === null ? null : Number(p.weight),
        dataCompleteness:
          p.dataCompleteness === null ? null : Number(p.dataCompleteness),
        metricCount: p.metrics.length,
      })),
    },
  };
}
