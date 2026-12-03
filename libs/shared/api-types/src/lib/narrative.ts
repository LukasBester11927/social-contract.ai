/**
 * The narrative shapes that arrived with Phase 2: ordered evidence blocks on
 * a metric, and ordered insight bullets on a scope.
 *
 * Both sit alongside the single narrative columns Phase 1 already had, rather
 * than replacing them. `metric_value.evidence_text` is one paragraph about a
 * reading; these are the several labelled blocks the design renders.
 */
export interface EvidenceBlock {
  displayOrder: number;
  label: string;
  body: string;
  /** `finding`, `context`, `risk`, `source` or `action`. */
  evidenceType: string;
  sourceReference: string | null;
}

export interface Insight {
  /** `strength`, `risk`, `watch` or `opportunity`. */
  insightType: string;
  displayOrder: number;
  body: string;
  sourceReference: string | null;
}
