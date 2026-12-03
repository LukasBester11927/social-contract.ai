import type { EvidenceBlock } from './narrative';

/**
 * One metric for one municipality: the evidence tab.
 *
 * The gauge needs three numbers, not one. The municipality's score on its own
 * means nothing to a reader without knowing where the province and the
 * country sit, so `comparison` comes back in the same response instead of a
 * second call.
 */
export interface MetricDetail {
  code: string;
  name: string;
  shortName: string | null;
  description: string | null;
  theme: string | null;
  unit: string;
  /**
   * The source's own wording for the unit, such as `% total expenditure`.
   *
   * `unit` is the bucket a formatter switches on; this is what makes the
   * figure readable. Null for a metric imported before the SCI workbook,
   * which is the only format that states one.
   */
  unitLabel: string | null;
  /** The pillar this metric is scored under. Null for the older workbook formats. */
  pillar: { code: string; name: string } | null;
  /** `higher_is_better` or `lower_is_better`. The gauge inverts on the second. */
  direction: string;
  decimalPlaces: number;
  /** Gauge bounds. 0 and 10 for every SCI metric, other ranges for context indicators. */
  scaleMin: number;
  scaleMax: number;
  iconKey: string | null;
  methodologyNote: string | null;
  /** The metric's own citation, from the catalogue rather than this reading. */
  sourceReference: string | null;
}

export interface MetricReading {
  score: number | null;
  /** The underlying figure before scoring, for example 84.2 percent. */
  rawValue: number | null;
  /**
   * The underlying reading when it is a phrase rather than a figure: an audit
   * opinion, a five-year trend. Set instead of `rawValue`, never alongside it.
   */
  rawValueText: string | null;
  /** The source's word for the score: `Strong`, `Moderately Weak`. */
  assessment: string | null;
  /** What the score note says about the band this reading fell in. */
  scoreNote: string | null;
  /** This metric's share of its pillar, and of the whole index, as imported. */
  weightWithinPillar: number | null;
  effectiveWeight: number | null;
  /** Flagged in the source as one CoGTA reports on in its own right. */
  isCogtaPriority: boolean;
  /** The source's citation key for the working papers behind this reading. */
  evidenceReference: string | null;
  methodologyVersion: string | null;
  /** `reported`, `not_available` or `not_applicable`. */
  dataStatus: string;
  basis: string;
}

/**
 * The evidence block: what the analyst wrote about this reading.
 *
 * Three single fields on `metric_value`, written at import time. The richer
 * `blocks` array below came with Phase 2 and is what an analyst edits by hand.
 * Both are returned: not every metric has blocks.
 */
export interface MetricEvidence {
  evidenceText: string | null;
  interpretation: string | null;
  sourceReference: string | null;
}

export interface MetricComparison {
  /**
   * Mean of the published municipal scores on this metric in that group.
   * Null when nothing in the group has been scored.
   */
  average: number | null;
  /** How many municipalities the average was taken over. */
  municipalityCount: number;
  /**
   * The province's or country's own assessed value for this metric, from its
   * index_scope row. Distinct from `average`: an analyst's provincial reading
   * is not necessarily the mean of the municipalities under it.
   */
  assessed: number | null;
}

export interface MetricEvidenceResponse {
  period: { id: string; label: string } | null;
  municipality: {
    code: string;
    name: string;
    slug: string;
    province: { abbreviation: string; name: string };
  };
  metric: MetricDetail;
  /** Null when this municipality has no reading for this metric in this period. */
  reading: MetricReading | null;
  evidence: MetricEvidence | null;
  /**
   * The ordered evidence blocks from `metric_evidence`. Empty until an
   * analyst has written any, in which case `evidence` above is all there is.
   */
  blocks: EvidenceBlock[];
  comparison: {
    provincial: MetricComparison;
    national: MetricComparison;
  };
}
