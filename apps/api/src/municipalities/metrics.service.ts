import type {
  EvidenceBlock,
  MetricComparison,
  MetricEvidenceResponse,
} from '@social-contracts/shared/api-types';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber, toRoundedNumber } from '../db/numeric';
import {
  indexScope,
  metricDefinition,
  metricEvidence,
  metricValue,
  municipality,
  pillar,
  province,
} from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import { resolveMunicipalityReadPeriod } from '../periods/periods.service';
import { readingAssessment, readingScore } from './reading-score';

const EMPTY_COMPARISON: MetricComparison = {
  average: null,
  municipalityCount: 0,
  assessed: null,
};

/**
 * Provincial and national means for one metric, from one pass over the table.
 *
 * Both numbers come from the same set of rows, so `FILTER (WHERE ...)` gets
 * them in one aggregate instead of running the query twice with different
 * WHERE clauses. Postgres evaluates the filter per aggregate, so
 * the national figures see every row and the provincial ones see a subset.
 *
 * `count(score)`, not `count(*)`. A municipality with a
 * `not_available` reading has a row but a null score, and it should not
 * inflate the denominator the average is reported against.
 *
 * Over the stored `score`, which for a workbook reading is the snapshot taken
 * at import rather than the score `readingScore` derives. Deriving it for
 * every municipality in the country is the same problem the leaderboard has
 * with `overall_score`, and the answer is the same: the two agree as long as
 * readings change by re-import.
 *
 * @param provinceId Scopes the provincial half of the aggregate.
 * @returns The two averages and the two denominators, as driver strings.
 *   Undefined only if the aggregate returns no row, which Postgres does not
 *   do for an ungrouped aggregate.
 */
async function loadAverages(
  metricDefinitionId: string,
  periodId: string,
  provinceId: string,
) {
  const [row] = await db
    .select({
      provincialAverage: sql<
        string | null
      >`avg(${metricValue.score}) filter (where ${municipality.provinceId} = ${provinceId})`,
      provincialCount: sql<string>`count(${metricValue.score}) filter (where ${municipality.provinceId} = ${provinceId})`,
      nationalAverage: sql<string | null>`avg(${metricValue.score})`,
      nationalCount: sql<string>`count(${metricValue.score})`,
    })
    .from(metricValue)
    .innerJoin(
      indexScope,
      and(
        eq(indexScope.id, metricValue.indexScopeId),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .innerJoin(municipality, eq(municipality.id, indexScope.municipalityId))
    .where(
      and(
        eq(metricValue.metricDefinitionId, metricDefinitionId),
        eq(metricValue.reportingPeriodId, periodId),
        isNull(metricValue.supersededAt),
        eq(municipality.isPublished, true),
      ),
    );

  return row;
}

/**
 * The province's and the country's own assessed readings for this metric.
 *
 * Two rows at most, so one query with an OR beats two round trips.
 *
 * @param provinceId Selects which provincial scope to read.
 * @returns Both readings, each null when that scope has no value recorded.
 */
async function loadAssessed(
  metricDefinitionId: string,
  periodId: string,
  provinceId: string,
) {
  const rows = await db
    .select({ scopeType: indexScope.scopeType, score: metricValue.score })
    .from(metricValue)
    .innerJoin(indexScope, eq(indexScope.id, metricValue.indexScopeId))
    .where(
      and(
        eq(metricValue.metricDefinitionId, metricDefinitionId),
        eq(metricValue.reportingPeriodId, periodId),
        isNull(metricValue.supersededAt),
        or(
          and(
            eq(indexScope.scopeType, 'provincial'),
            eq(indexScope.provinceId, provinceId),
          ),
          eq(indexScope.scopeType, 'national'),
        ),
      ),
    );

  return {
    provincial: toNumber(rows.find((r) => r.scopeType === 'provincial')?.score ?? null),
    national: toNumber(rows.find((r) => r.scopeType === 'national')?.score ?? null),
  };
}

/**
 * One metric, one municipality, with the context the gauge needs.
 *
 * Two 404s are possible and they mean different things, so they are separate
 * checks with separate messages: the municipality does not exist, or the
 * metric key is not in the catalogue. A missing *reading* is neither. That is
 * a 200 with `reading: null`, because "we have not assessed this yet" is a
 * real answer the page is designed to show.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @param metricKey A `metric_definition.code`, already lower-cased.
 * @param year Reporting period label, or undefined for the newest period the
 *   municipality holds current data in.
 */
export async function getMetricEvidence(
  code: string,
  metricKey: string,
  year: string | undefined,
): Promise<MetricEvidenceResponse> {
  const [[record], [definition], period] = await Promise.all([
    db
      .select({
        id: municipality.id,
        code: municipality.demarcationCode,
        name: municipality.name,
        slug: municipality.slug,
        provinceId: municipality.provinceId,
        provinceAbbreviation: province.abbreviation,
        provinceName: province.name,
      })
      .from(municipality)
      .innerJoin(province, eq(province.id, municipality.provinceId))
      .where(
        and(eq(municipality.demarcationCode, code), eq(municipality.isPublished, true)),
      )
      .limit(1),
    db
      .select({
        id: metricDefinition.id,
        code: metricDefinition.code,
        name: metricDefinition.name,
        shortName: metricDefinition.shortName,
        description: metricDefinition.description,
        theme: metricDefinition.theme,
        unit: metricDefinition.unit,
        unitLabel: metricDefinition.unitLabel,
        pillarCode: pillar.code,
        pillarName: pillar.name,
        direction: metricDefinition.direction,
        decimalPlaces: metricDefinition.decimalPlaces,
        scaleMin: metricDefinition.scaleMin,
        scaleMax: metricDefinition.scaleMax,
        iconKey: metricDefinition.iconKey,
        methodologyNote: metricDefinition.methodologyNote,
        sourceReference: metricDefinition.sourceReference,
      })
      .from(metricDefinition)
      // Left joined: `pillar_id` is null on every metric the two older
      // workbook formats wrote, and the evidence tab still has to open.
      .leftJoin(pillar, eq(pillar.id, metricDefinition.pillarId))
      .where(
        and(eq(metricDefinition.code, metricKey), eq(metricDefinition.isActive, true)),
      )
      .limit(1),
    resolveMunicipalityReadPeriod(code, year),
  ]);

  if (!record) {
    throw new NotFoundError(`No published municipality with code ${code}`);
  }

  if (!definition) {
    throw new NotFoundError(`No active metric with key ${metricKey}`);
  }

  const header: MetricEvidenceResponse['municipality'] = {
    code: record.code,
    name: record.name,
    slug: record.slug,
    province: {
      abbreviation: record.provinceAbbreviation,
      name: record.provinceName,
    },
  };

  const metric: MetricEvidenceResponse['metric'] = {
    code: definition.code,
    name: definition.name,
    shortName: definition.shortName,
    description: definition.description,
    theme: definition.theme,
    unit: definition.unit,
    unitLabel: definition.unitLabel,
    pillar: definition.pillarCode
      ? { code: definition.pillarCode, name: definition.pillarName as string }
      : null,
    direction: definition.direction,
    decimalPlaces: definition.decimalPlaces,
    scaleMin: Number(definition.scaleMin),
    scaleMax: Number(definition.scaleMax),
    iconKey: definition.iconKey,
    methodologyNote: definition.methodologyNote,
    sourceReference: definition.sourceReference,
  };

  if (!period) {
    return {
      period: null,
      municipality: header,
      metric,
      reading: null,
      evidence: null,
      blocks: [],
      comparison: {
        provincial: EMPTY_COMPARISON,
        national: EMPTY_COMPARISON,
      },
    };
  }

  const scopeId = await municipalScopeId(record.id);

  const [[reading], averages, assessed, blocks] = await Promise.all([
    db
      .select({
        score: metricValue.score,
        scoringRule: metricValue.scoringRule,
        rawValue: metricValue.rawValue,
        rawValueText: metricValue.rawValueText,
        assessment: metricValue.assessment,
        scoreNote: metricValue.scoreNote,
        weightWithinPillar: metricValue.weightWithinPillar,
        effectiveWeight: metricValue.effectiveWeight,
        isCogtaPriority: metricValue.isCogtaPriority,
        evidenceReference: metricValue.evidenceReference,
        methodologyVersion: metricValue.methodologyVersion,
        dataStatus: metricValue.dataStatus,
        basis: metricValue.basis,
        evidenceText: metricValue.evidenceText,
        interpretation: metricValue.interpretation,
        sourceReference: metricValue.sourceReference,
      })
      .from(metricValue)
      .innerJoin(
        indexScope,
        and(
          eq(indexScope.id, metricValue.indexScopeId),
          eq(indexScope.scopeType, 'municipal'),
          eq(indexScope.municipalityId, record.id),
        ),
      )
      .where(
        and(
          eq(metricValue.metricDefinitionId, definition.id),
          eq(metricValue.reportingPeriodId, period.id),
          isNull(metricValue.supersededAt),
        ),
      )
      .limit(1),
    loadAverages(definition.id, period.id, record.provinceId),
    loadAssessed(definition.id, period.id, record.provinceId),
    scopeId
      ? loadEvidenceBlocks(scopeId, definition.id, period.id)
      : Promise.resolve([]),
  ]);

  const score = reading ? readingScore(reading) : null;

  return {
    period,
    municipality: header,
    metric,
    reading: reading
      ? {
          score,
          rawValue: toNumber(reading.rawValue),
          rawValueText: reading.rawValueText,
          assessment: readingAssessment(reading, score),
          scoreNote: reading.scoreNote,
          weightWithinPillar: toNumber(reading.weightWithinPillar),
          effectiveWeight: toNumber(reading.effectiveWeight),
          isCogtaPriority: reading.isCogtaPriority,
          evidenceReference: reading.evidenceReference,
          methodologyVersion: reading.methodologyVersion,
          dataStatus: reading.dataStatus,
          basis: reading.basis,
        }
      : null,
    evidence: reading
      ? {
          evidenceText: reading.evidenceText,
          interpretation: reading.interpretation,
          sourceReference: reading.sourceReference,
        }
      : null,
    blocks,
    comparison: {
      provincial: {
        average: toRoundedNumber(averages?.provincialAverage ?? null),
        municipalityCount: Number(averages?.provincialCount ?? 0),
        assessed: assessed.provincial,
      },
      national: {
        average: toRoundedNumber(averages?.nationalAverage ?? null),
        municipalityCount: Number(averages?.nationalCount ?? 0),
        assessed: assessed.national,
      },
    },
  };
}

/**
 * The ordered evidence blocks for one metric.
 *
 * Phase 2 gave evidence its own table. Before that the whole of it was three
 * columns on `metric_value`, which the response still carries: an analyst who
 * has not written blocks yet leaves this empty and the page falls back.
 */
async function loadEvidenceBlocks(
  scopeId: string,
  metricDefinitionId: string,
  periodId: string,
): Promise<EvidenceBlock[]> {
  const rows = await db
    .select({
      displayOrder: metricEvidence.displayOrder,
      label: metricEvidence.label,
      body: metricEvidence.body,
      evidenceType: metricEvidence.evidenceType,
      sourceReference: metricEvidence.sourceReference,
    })
    .from(metricEvidence)
    .where(
      and(
        eq(metricEvidence.indexScopeId, scopeId),
        eq(metricEvidence.metricDefinitionId, metricDefinitionId),
        eq(metricEvidence.reportingPeriodId, periodId),
      ),
    )
    .orderBy(asc(metricEvidence.displayOrder));

  return rows;
}

/**
 * The municipality's own `index_scope` id, which the evidence blocks hang off.
 *
 * @returns The scope id, or null when the seed has not created one yet.
 */
async function municipalScopeId(municipalityId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: indexScope.id })
    .from(indexScope)
    .where(
      and(
        eq(indexScope.municipalityId, municipalityId),
        eq(indexScope.scopeType, 'municipal'),
      ),
    )
    .limit(1);

  return row?.id ?? null;
}
