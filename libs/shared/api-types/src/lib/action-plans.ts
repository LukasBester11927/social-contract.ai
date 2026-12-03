/**
 * The Action plan tab: what a municipality intends to do about the metrics it
 * scored badly on.
 */
export interface ActionPlanStep {
  sequenceNumber: number;
  heading: string;
  body: string;
  /** The workbook theme this step groups under, for example `revenue`. */
  theme: string;
}

export interface ActionPlanEntry {
  metric: {
    code: string;
    name: string;
    shortName: string | null;
    iconKey: string | null;
  };
  /** The metric's current score, for context beside the target. */
  currentScore: number | null;
  /** Points the plan expects to move the score by. Can be negative. */
  targetScoreDelta: number | null;
  /** The band being aimed for, in the client's own wording. */
  targetSciLabel: string | null;
  summary: string | null;
  steps: ActionPlanStep[];
}

export interface ActionPlanResponse {
  period: { id: string; label: string } | null;
  municipality: { code: string; name: string; slug: string };
  plans: ActionPlanEntry[];
}
