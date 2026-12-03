import type {
  ActionPlanEntry,
  ActionPlanResponse,
  ActionPlanStep,
} from '@social-contracts/shared/api-types';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { toNumber } from '../db/numeric';
import {
  actionPlan,
  actionPlanItem,
  indexScope,
  metricDefinition,
  metricValue,
  municipality,
} from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import { resolveMunicipalityReadPeriod } from '../periods/periods.service';
import { readingScore } from './reading-score';

/**
 * The Action plan tab for one municipality.
 *
 * Two queries, not one per plan. The plans come back first, then every step
 * for them in a single `IN`. A municipality has at most a few dozen plans,
 * so that is one extra round trip instead of a few dozen.
 *
 * @param code Demarcation code, already upper-cased by the schema.
 * @param year A reporting period label, or undefined for the newest period the
 *   municipality holds current data in.
 * @returns Every plan for the period with its numbered steps, ordered as the
 *   analyst wrote them. Empty when nothing has been planned yet, which is a
 *   normal state and not an error.
 * @throws NotFoundError When the municipality is unknown or unpublished.
 */
export async function getActionPlan(
  code: string,
  year: string | undefined,
): Promise<ActionPlanResponse> {
  const [[record], period] = await Promise.all([
    db
      .select({
        id: municipality.id,
        code: municipality.demarcationCode,
        name: municipality.name,
        slug: municipality.slug,
      })
      .from(municipality)
      .where(
        and(eq(municipality.demarcationCode, code), eq(municipality.isPublished, true)),
      )
      .limit(1),
    resolveMunicipalityReadPeriod(code, year),
  ]);

  if (!record) {
    throw new NotFoundError(`No published municipality with code ${code}`);
  }

  const header = { code: record.code, name: record.name, slug: record.slug };

  if (!period) {
    return { period: null, municipality: header, plans: [] };
  }

  const plans = await db
    .select({
      id: actionPlan.id,
      targetScoreDelta: actionPlan.targetScoreDelta,
      targetSciLabel: actionPlan.targetSciLabel,
      summary: actionPlan.summary,
      metricCode: metricDefinition.code,
      metricName: metricDefinition.name,
      metricShortName: metricDefinition.shortName,
      metricIconKey: metricDefinition.iconKey,
      displayOrder: metricDefinition.displayOrder,
      // The current reading, so the page can show where the plan starts from
      // next to where it intends to get to.
      currentScore: metricValue.score,
      scoringRule: metricValue.scoringRule,
      rawValue: metricValue.rawValue,
      rawValueText: metricValue.rawValueText,
    })
    .from(actionPlan)
    .innerJoin(
      indexScope,
      and(
        eq(indexScope.id, actionPlan.indexScopeId),
        eq(indexScope.scopeType, 'municipal'),
        eq(indexScope.municipalityId, record.id),
      ),
    )
    .innerJoin(metricDefinition, eq(metricDefinition.id, actionPlan.metricDefinitionId))
    .leftJoin(
      metricValue,
      and(
        eq(metricValue.indexScopeId, actionPlan.indexScopeId),
        eq(metricValue.metricDefinitionId, actionPlan.metricDefinitionId),
        eq(metricValue.reportingPeriodId, actionPlan.reportingPeriodId),
        isNull(metricValue.supersededAt),
      ),
    )
    .where(eq(actionPlan.reportingPeriodId, period.id))
    .orderBy(asc(metricDefinition.displayOrder), asc(metricDefinition.name));

  if (plans.length === 0) {
    return { period, municipality: header, plans: [] };
  }

  const steps = await db
    .select({
      actionPlanId: actionPlanItem.actionPlanId,
      sequenceNumber: actionPlanItem.sequenceNumber,
      heading: actionPlanItem.heading,
      body: actionPlanItem.body,
      theme: actionPlanItem.theme,
    })
    .from(actionPlanItem)
    .where(
      inArray(
        actionPlanItem.actionPlanId,
        plans.map((plan) => plan.id),
      ),
    )
    .orderBy(asc(actionPlanItem.sequenceNumber));

  const byPlan = new Map<string, ActionPlanStep[]>();

  for (const step of steps) {
    const list = byPlan.get(step.actionPlanId);
    const entry = {
      sequenceNumber: step.sequenceNumber,
      heading: step.heading,
      body: step.body,
      theme: step.theme,
    };
    if (list) {
      list.push(entry);
    } else {
      byPlan.set(step.actionPlanId, [entry]);
    }
  }

  const entries: ActionPlanEntry[] = plans.map((plan) => ({
    metric: {
      code: plan.metricCode,
      name: plan.metricName,
      shortName: plan.metricShortName,
      iconKey: plan.metricIconKey,
    },
    currentScore: readingScore({ ...plan, score: plan.currentScore }),
    targetScoreDelta: toNumber(plan.targetScoreDelta),
    targetSciLabel: plan.targetSciLabel,
    summary: plan.summary,
    steps: byPlan.get(plan.id) ?? [],
  }));

  return { period, municipality: header, plans: entries };
}
