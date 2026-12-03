import type { MetricImportIssue } from '@social-contracts/shared/api-types';
import {
  assessmentFor,
  dataCompletenessFrom,
  metricScoreFrom,
  phraseMatches,
  pillarScoreFrom,
  type ScoringRule,
} from '../municipalities/sci-formulas';
import { parseScoreFormula } from './score-formula.parser';
import {
  normaliseLabel,
  type ParsedSciWorkbook,
  type SciWorkbookMetric,
  type SciWorkbookPillar,
} from './sci-workbook.parser';

/**
 * Judging an SCI workbook against the register.
 *
 * Pure, and deliberately so: the pillars are passed in rather than read, so
 * every rule here can be tested without a database. Constraints that Postgres
 * also enforces are repeated, because the database can only refuse the whole
 * statement and the point of an upload is to be told which row is wrong.
 */

/** What the register tells the validator about one pillar. */
export interface PillarEntry {
  id: string;
  code: string;
  name: string;
}

/** A metric row that passed every check, in the shape the writer wants. */
export interface ValidatedWorkbookMetric {
  sheetName: string;
  rowNumber: number;
  /** Derived from the pillar and the metric name. See {@link metricCodeFor}. */
  code: string;
  name: string;
  /** One of the buckets `chk_metric_definition_unit` allows. */
  unit: string;
  /** The workbook's own wording for the unit, kept beside the bucket. */
  unitLabel: string | null;
  direction: 'higher_is_better' | 'lower_is_better';
  displayOrder: number;
  /** Numeric readings only. Null when the reading is a phrase. */
  rawValue: string | null;
  /** Phrase readings only. Never set alongside {@link rawValue}. */
  rawValueText: string | null;
  /**
   * Worked out from the raw value by {@link scoringRule}, never read from
   * the sheet. Written as a snapshot for the SQL averages; the stats page
   * derives it again on every request.
   */
  score: string | null;
  /** The row's `Score /10` formula, as data. Null for a row nobody assessed. */
  scoringRule: ScoringRule | null;
  /** {@link assessmentFor} the derived score, not the sheet's cached word. */
  assessment: string | null;
  weightWithinPillar: string | null;
  effectiveWeight: string | null;
  scoreNote: string | null;
  evidenceReference: string | null;
  methodologyVersion: string | null;
  weightRationale: string | null;
  isCogtaPriority: boolean;
  sourceReference: string | null;
  dataStatus: string;
}

/** A pillar sheet that passed every check. */
export interface ValidatedWorkbookPillar {
  pillarId: string;
  pillarCode: string;
  sheetName: string;
  displayOrder: number;
  /** 0 to 10. */
  score: string;
  /** 0 to 1. */
  weight: string | null;
  /** `score * weight`, matching what the seed writes. Not the workbook's /100 figure. */
  weightedScore: string | null;
  dataCompleteness: string | null;
  judgement: string | null;
  keyUpdate: string | null;
  metrics: ValidatedWorkbookMetric[];
}

export interface ValidatedSciWorkbook {
  pillars: ValidatedWorkbookPillar[];
  /**
   * The weighted sum of the pillar scores, 0 to 10.
   *
   * Computed here rather than read off the summary sheet, for the reason the
   * seed states: a headline lifted from one cell can disagree with the pillars
   * printed underneath it, and then nobody can say which is wrong.
   *
   * Null when not one pillar states a weight, since an unweighted mean of
   * eight pillars is a different number that nobody asked for.
   */
  overallScore: string | null;
  profile: ValidatedProfile;
  issues: MetricImportIssue[];
}

/** The profile block, parsed into what the register stores. */
export interface ValidatedProfile {
  population: number | null;
  /** In rand, expanded from the workbook's "R 42.0 billion". */
  gdpRand: string | null;
  coreEconomicSectors: string | null;
  websiteUrl: string | null;
  /**
   * The summary sheet's "Last update" as `YYYY-MM-DD`, which is what dates
   * the headline on `sci_score.report_date`. Null when the sheet states none
   * or states one that is not a date.
   */
  reportDate: string | null;
}

/**
 * Pillar names that are not the register's own.
 *
 * The workbook titles its sheets in full ("Transparency, Accountability &
 * Public Participation") where the register is terse ("Transparency and
 * Accountability"), and neither is going to be renamed to suit the other.
 * Matching is tried against the register first, so a pillar renamed there
 * keeps working without an entry here.
 */
const PILLAR_ALIASES: Record<string, string> = {
  'audit outcomes': 'audit_outcomes',
  'procurement and supply chain management': 'procurement_scm',
  'procurement and scm': 'procurement_scm',
  'financial management and sustainability': 'financial_management',
  'financial management': 'financial_management',
  'administrative and institutional capacity': 'administrative_capacity',
  'administrative capacity': 'administrative_capacity',
  'transparency accountability and public participation': 'transparency_accountability',
  'transparency and accountability': 'transparency_accountability',
  'service delivery and infrastructure': 'service_delivery',
  'service delivery': 'service_delivery',
  'economic competitiveness and investment': 'economic_competitiveness',
  'economic competitiveness': 'economic_competitiveness',
  'livability equity and social conditions': 'spatial_equity',
  'liveability equity and social conditions': 'spatial_equity',
  'livability and equity': 'spatial_equity',
  'spatial equity and social contract': 'spatial_equity',
};

/**
 * Unit wording mapped onto the buckets `chk_metric_definition_unit` allows.
 *
 * Matched on a prefix, because the workbook qualifies its units as often as
 * not: `%`, `% households` and `% total expenditure` are all percentages, and
 * the qualifier is kept verbatim in `unit_label` rather than being flattened
 * away here.
 */
const UNIT_PREFIXES: [string, string][] = [
  ['%', 'percent'],
  ['percent', 'percent'],
  ['official regulatory %', 'percent'],
  ['enum', 'status'],
  ['count', 'count'],
  ['number', 'count'],
  ['ratio', 'ratio'],
  ['x ', 'ratio'],
  ['months', 'months'],
  ['days', 'days'],
  ['years', 'index'],
  ['r ', 'rand'],
  ['rand', 'rand'],
  ['evidence tests met', 'index'],
  ['sci survey mean', 'index'],
  ['annual %', 'percent'],
  ['5 year percentage point change', 'percent'],
];

/**
 * Data status wording mapped onto `chk_metric_value_status`.
 *
 * The workbook says AVAILABLE where the column says `reported`. Anything
 * unrecognised is an error rather than a silent `reported`: a row the analyst
 * meant to mark as a gap would otherwise be published as an assessment.
 */
const DATA_STATUSES: Record<string, string> = {
  available: 'reported',
  reported: 'reported',
  'not available': 'not_available',
  unavailable: 'not_available',
  'no data': 'not_available',
  pending: 'not_available',
  'not applicable': 'not_applicable',
  'n a': 'not_applicable',
};

/** Mirrors `numeric(18, 4)` on `metric_value.raw_value`. */
const MAX_RAW_MAGNITUDE = 1e14;

/** How much of an offending cell is quoted back in an issue. */
const MAX_RAW_VALUE_LENGTH = 120;

/** `metric_definition.code` is varchar(160). */
const MAX_CODE_LENGTH = 160;

/** Multipliers the GDP cell writes out in words. */
const GDP_SCALES: Record<string, number> = {
  trillion: 1e12,
  billion: 1e9,
  million: 1e6,
  thousand: 1e3,
  bn: 1e9,
  m: 1e6,
  k: 1e3,
};

/** Trim and clip a cell for quoting back in an issue. */
function quote(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed === '') {
    return null;
  }

  return trimmed.length > MAX_RAW_VALUE_LENGTH
    ? `${trimmed.slice(0, MAX_RAW_VALUE_LENGTH)}...`
    : trimmed;
}

/**
 * Read a cell as a number.
 *
 * Spaces are dropped because spreadsheets group digits with them, and `\s`
 * covers the non-breaking space that actually arrives from a pasted cell.
 * A trailing per-cent sign is dropped too: the unit column already says the
 * reading is a percentage, and `93%` in a cell whose unit is `%` means 93.
 *
 * Commas are refused outright. `1,234` is a thousand separator to one person
 * and a decimal point to another, and guessing wrong is a silent factor of a
 * thousand.
 *
 * @returns The text to store, or null when the cell is not a number. Which of
 *   the two is not an error on its own: an audit opinion is a perfectly good
 *   reading, it just goes in a different column.
 */
function readNumber(text: string): string | null {
  const cleaned = text.replace(/\s/g, '').replace(/%$/, '');

  if (cleaned === '' || cleaned.includes(',')) {
    return null;
  }

  return /^[+-]?\d+(\.\d+)?$/.test(cleaned) ? cleaned : null;
}

/**
 * Round to the scale the column holds, as text.
 *
 * Every score and weight in this file is computed, and a formula that should
 * land on 10 hands over 10.000000000000002 often enough to matter. Rounding
 * to what Postgres will round to anyway is the difference between a stored 10
 * and a rejected row telling an analyst "Scores run from 0 to 10" beside a
 * cell reading 10.
 */
function toScale(value: string, scale: number): string {
  return Number(value).toFixed(scale);
}

/**
 * A stable key for a metric the workbook names but does not code.
 *
 * The pillar is part of the key because the names are not unique across the
 * file on their own: procurement's "Consequence management relating to
 * procurement failures" and transparency's "Consequence-management
 * performance" collapse to nearly the same slug, and two pillars measuring
 * "Internal controls" would collapse exactly.
 *
 * Derived rather than stored, so re-uploading a corrected workbook updates
 * the readings it already wrote instead of creating a second catalogue beside
 * them. That makes the metric name load bearing: renaming one in the workbook
 * creates a new metric and orphans the old one's history. There is nothing in
 * the file that is both stable and unique to do better with.
 *
 * @param pillarCode The register's code, not the sheet name, so retitling a
 *   sheet does not rewrite every key under it.
 */
export function metricCodeFor(pillarCode: string, name: string): string {
  const slug = normaliseLabel(name).replace(/ /g, '_');

  return `${pillarCode}.${slug}`.slice(0, MAX_CODE_LENGTH);
}

/**
 * The bucket a unit label falls into.
 *
 * @returns One of the values `chk_metric_definition_unit` allows, defaulting
 *   to `score` for a unit nobody has seen before. A wrong bucket makes a
 *   number format oddly; a rejected import makes it invisible.
 */
export function unitBucketFor(unitLabel: string): string {
  const normalised = normaliseLabel(unitLabel);
  const raw = unitLabel.trim().toLowerCase();

  for (const [prefix, bucket] of UNIT_PREFIXES) {
    const normalisedPrefix = normaliseLabel(prefix);

    // `%` normalises to nothing at all, and every string starts with nothing,
    // so a prefix that survives normalisation empty has to be matched raw or
    // it swallows the whole table.
    if (
      raw.startsWith(prefix) ||
      (normalisedPrefix !== '' && normalised.startsWith(normalisedPrefix))
    ) {
      return bucket;
    }
  }

  return 'score';
}

/**
 * Expand the profile block's GDP cell into rand.
 *
 * "R 42.0 billion" is how the workbook writes it and how a reader wants to
 * see it, but not how two municipalities can be compared. The word is the
 * multiplier; a cell with no word is taken at face value.
 *
 * @returns The amount as text for the `numeric` column, or null when the cell
 *   is absent or is not an amount.
 */
export function readGdp(text: string | null): string | null {
  if (!text) {
    return null;
  }

  const match = /^r?\s*([\d.\s]+)\s*([a-z]*)$/i.exec(text.trim());

  if (!match) {
    return null;
  }

  const amount = readNumber(match[1]);

  if (amount === null) {
    return null;
  }

  const scale = match[2] === '' ? 1 : GDP_SCALES[match[2].toLowerCase()];

  return scale === undefined ? null : (Number(amount) * scale).toFixed(2);
}

/**
 * Match a pillar sheet to a pillar in the register.
 *
 * @param byName The register's pillars, keyed by their normalised name.
 * @returns The pillar, or null when nothing in the register answers to it.
 */
function resolvePillar(
  name: string,
  byName: Map<string, PillarEntry>,
  byCode: Map<string, PillarEntry>,
): PillarEntry | null {
  const normalised = normaliseLabel(name);
  const aliasCode = PILLAR_ALIASES[normalised];

  return byName.get(normalised) ?? (aliasCode ? (byCode.get(aliasCode) ?? null) : null);
}

/**
 * Check one metric row.
 *
 * @param issues Appended to. A row that fails leaves an error behind and
 *   returns null; the caller decides that any error stops the whole file.
 * @returns The row in writable shape, or null when it was refused.
 */
function validateMetric(
  metric: SciWorkbookMetric,
  pillarCode: string,
  displayOrder: number,
  sheetName: string,
  seen: Map<string, number>,
  issues: MetricImportIssue[],
): ValidatedWorkbookMetric | null {
  const reject = (
    errorCode: MetricImportIssue['errorCode'],
    columnName: string | null,
    rawValue: string | null,
    message: string,
  ): null => {
    issues.push({
      severity: 'error',
      sheetName,
      rowNumber: metric.rowNumber,
      columnName,
      metricName: metric.name,
      rawValue,
      errorCode,
      message,
    });

    return null;
  };

  const code = metricCodeFor(pillarCode, metric.name);
  const firstSeenAt = seen.get(code);

  if (firstSeenAt !== undefined) {
    return reject(
      'DUPLICATE_METRIC',
      'Metric',
      quote(metric.name),
      `"${metric.name}" is already on row ${firstSeenAt} of ${sheetName}. One reading per metric per period.`,
    );
  }

  seen.set(code, metric.rowNumber);

  const statusKey = normaliseLabel(metric.dataStatus);
  const dataStatus =
    metric.dataStatus === '' ? 'reported' : (DATA_STATUSES[statusKey] ?? null);

  if (dataStatus === null) {
    return reject(
      'INVALID_DATA_STATUS',
      'Data Status',
      quote(metric.dataStatus),
      `"${metric.dataStatus}" is not a data status. Use AVAILABLE, NOT AVAILABLE or NOT APPLICABLE.`,
    );
  }

  const numeric = readNumber(metric.rawValue);
  let rawValue: string | null = null;
  let rawValueText: string | null = null;

  if (numeric !== null) {
    if (Math.abs(Number(numeric)) >= MAX_RAW_MAGNITUDE) {
      return reject(
        'NUMBER_TOO_LARGE',
        'Raw Value',
        quote(metric.rawValue),
        'Too large to store: the column holds fourteen digits before the decimal point',
      );
    }

    rawValue = numeric;
  } else if (metric.rawValue !== '') {
    rawValueText = metric.rawValue;
  }

  // chk_metric_value_reported_has_value, checked here so the uploader is told
  // which row is empty rather than watching the whole statement fail.
  if (dataStatus === 'reported' && rawValue === null && !rawValueText) {
    return reject(
      'NO_READING',
      'Raw Value',
      null,
      `"${metric.name}" is marked available but carries no raw value. Mark it NOT AVAILABLE for a gap.`,
    );
  }

  const scoringRule = metric.scoreFormula
    ? parseScoreFormula(metric.scoreFormula, metric.rawValueCell)
    : null;

  let score: string | null = null;

  // A row marked as a gap is never scored, so its formula does not matter and
  // one the reader cannot parse is not worth stopping the file over.
  if (dataStatus === 'reported') {
    if (!metric.scoreFormula) {
      // No formula to derive from, so the cell's own number is the score. The
      // prototype's Livability & Equity sheet is the case: seven typed scores
      // under "DECISION REQUIRED", because nobody has set the thresholds yet.
      // With no rule stored, the score stays what was typed even if the raw
      // value is corrected later; adding the formula is what changes that.
      if (metric.score === '') {
        issues.push({
          severity: 'warning',
          sheetName,
          rowNumber: metric.rowNumber,
          columnName: 'Score /10',
          metricName: metric.name,
          rawValue: null,
          errorCode: 'NO_SCORE_FORMULA',
          message:
            'Score /10 is empty and has no formula, so this metric is stored unscored.',
        });
      } else {
        const typed = readNumber(metric.score);

        if (typed === null) {
          return reject(
            'INVALID_NUMBER',
            'Score /10',
            quote(metric.score),
            'Not a number. A metric with no score yet should be left blank rather than dashed out.',
          );
        }

        score = toScale(typed, 2);

        if (Number(score) < 0 || Number(score) > 10) {
          return reject(
            'SCORE_OUT_OF_RANGE',
            'Score /10',
            quote(metric.score),
            'Scores run from 0 to 10',
          );
        }
      }
    } else if (!scoringRule) {
      return reject(
        'UNREADABLE_SCORE_FORMULA',
        'Score /10',
        quote(`=${metric.scoreFormula}`),
        `The Score /10 formula is not one the importer can read. It takes a nested IF ladder over ${metric.rawValueCell || 'the raw value'}, a list of phrases, or IF(OR(${metric.rawValueCell || 'C'}<0,${metric.rawValueCell || 'C'}>10),"",${metric.rawValueCell || 'C'}).`,
      );
    }
  }

  if (dataStatus === 'reported' && scoringRule) {
    if (
      scoringRule.kind === 'phrases' &&
      !scoringRule.phrases.some((step) => phraseMatches(metric.rawValue, step.phrase))
    ) {
      return reject(
        'RAW_VALUE_NOT_SCORED',
        'Raw Value',
        quote(metric.rawValue),
        `Not one of the phrases the Score /10 formula scores. It takes: ${scoringRule.phrases
          .map((step) => `"${step.phrase}"`)
          .join(', ')}.`,
      );
    }

    const derived = metricScoreFrom(
      scoringRule,
      rawValue === null ? null : Number(rawValue),
      rawValueText,
    );

    if (derived === null) {
      return reject(
        'RAW_VALUE_NOT_SCORED',
        'Raw Value',
        quote(metric.rawValue),
        scoringRule.kind === 'range'
          ? `The Score /10 formula only scores ${scoringRule.min} to ${scoringRule.max}, so this reading is left unscored.`
          : 'Not a number, and the Score /10 formula scores a number.',
      );
    }

    score = toScale(String(derived), 2);

    if (Number(score) < 0 || Number(score) > 10) {
      return reject(
        'SCORE_OUT_OF_RANGE',
        'Score /10',
        score,
        `The Score /10 formula gives ${score} for this raw value, and scores run from 0 to 10`,
      );
    }

    // Excel's cached answer is compared and then dropped. A disagreement is a
    // workbook saved with calculation off, or a formula this reader has read
    // wrongly, and either way the person uploading it should hear about it.
    const cached = readNumber(metric.score);

    if (cached !== null && Math.abs(Number(cached) - Number(score)) >= 0.005) {
      issues.push({
        severity: 'warning',
        sheetName,
        rowNumber: metric.rowNumber,
        columnName: 'Score /10',
        metricName: metric.name,
        rawValue: quote(metric.score),
        errorCode: 'SCORE_FORMULA_MISMATCH',
        message: `The sheet shows ${cached}, but its formula gives ${Number(score)} for the raw value "${metric.rawValue}". ${Number(score)} is used.`,
      });
    }
  }

  const weight = (text: string): string | null => {
    const parsed = readNumber(text);

    return parsed === null || Number(parsed) < 0 || Number(parsed) > 1
      ? null
      : toScale(parsed, 8);
  };

  return {
    sheetName,
    rowNumber: metric.rowNumber,
    code,
    name: metric.name,
    unit: unitBucketFor(metric.unitLabel),
    unitLabel: metric.unitLabel || null,
    // Nothing in the file states the direction, and the scoring ladders that
    // would reveal it are formulas this reader does not evaluate. Every metric
    // is already scored out of 10 on the sheet, and higher is better on that
    // scale whichever way the underlying quantity runs.
    direction: 'higher_is_better',
    displayOrder,
    rawValue,
    rawValueText,
    score,
    scoringRule,
    assessment: assessmentFor(score === null ? null : Number(score)),
    weightWithinPillar: weight(metric.weightWithinPillar),
    effectiveWeight: weight(metric.effectiveWeight),
    scoreNote: metric.scoreNote || null,
    evidenceReference: metric.evidenceReference || null,
    methodologyVersion: metric.methodologyVersion || null,
    weightRationale: metric.weightRationale || null,
    isCogtaPriority: metric.isCogtaPriority,
    sourceReference: metric.primarySource || null,
    dataStatus,
  };
}

/**
 * Check one pillar sheet.
 *
 * The pillar score is the weighted mean of the metric scores this validator
 * has just derived, the same arithmetic the stats page runs. The sheet's own
 * `Pillar Score /10` is only the fallback, for a pillar whose metrics carry
 * no weights: it is a cached formula over column E, and column E is exactly
 * what is no longer being taken on trust.
 *
 * @returns The pillar in writable shape, or null when it could not be matched
 *   to the register, or has nothing to average and states no usable score.
 */
function validatePillar(
  sheet: SciWorkbookPillar,
  displayOrder: number,
  byName: Map<string, PillarEntry>,
  byCode: Map<string, PillarEntry>,
  seen: Map<string, number>,
  issues: MetricImportIssue[],
): ValidatedWorkbookPillar | null {
  const pillar = resolvePillar(sheet.name, byName, byCode);

  if (!pillar) {
    issues.push({
      severity: 'error',
      sheetName: sheet.sheetName,
      rowNumber: null,
      columnName: null,
      metricName: null,
      rawValue: quote(sheet.name),
      errorCode: 'UNKNOWN_PILLAR',
      message: `No pillar in the register is called "${sheet.name}". Add it, or retitle sheet "${sheet.sheetName}" to match.`,
    });

    return null;
  }

  const metrics = sheet.metrics
    .map((metric, index) =>
      validateMetric(metric, pillar.code, index + 1, sheet.sheetName, seen, issues),
    )
    .filter((metric): metric is ValidatedWorkbookMetric => metric !== null);

  const scored = metrics.map((metric) => ({
    score: metric.score === null ? null : Number(metric.score),
    weightWithinPillar:
      metric.weightWithinPillar === null ? null : Number(metric.weightWithinPillar),
    dataStatus: metric.dataStatus,
  }));
  const derived = pillarScoreFrom(scored);
  const stated = readNumber(sheet.score);
  const score = derived === null ? stated : String(derived);

  if (score === null || Number(score) < 0 || Number(score) > 10) {
    issues.push({
      severity: 'error',
      sheetName: sheet.sheetName,
      rowNumber: null,
      columnName: 'Pillar Score /10',
      metricName: null,
      rawValue: quote(sheet.score),
      errorCode: 'INVALID_PILLAR_SCORE',
      message: `No metric on sheet "${sheet.sheetName}" carries a weight to average with, and the pillar score it states, "${sheet.score}", is not a number from 0 to 10.`,
    });

    return null;
  }

  const weightText = readNumber(sheet.weight);
  const weight =
    weightText === null || Number(weightText) <= 0 || Number(weightText) > 1
      ? null
      : toScale(weightText, 4);

  // Both from the rows or both from the sheet. A pillar scored off the sheet's
  // own figure with a completeness worked out from rows that carry no score
  // would print 3.61 beside 0% assessed.
  const completenessText =
    derived === null
      ? readNumber(sheet.dataCompleteness)
      : (dataCompletenessFrom(scored)?.toString() ?? null);
  const completeness =
    completenessText === null ||
    Number(completenessText) < 0 ||
    Number(completenessText) > 1
      ? null
      : toScale(completenessText, 4);

  return {
    pillarId: pillar.id,
    pillarCode: pillar.code,
    sheetName: sheet.sheetName,
    displayOrder,
    score: toScale(score, 2),
    weight,
    // `score * weight`, which is what the seed stores and what the overall is
    // summed from. The workbook's own "Weighted Contribution /100" is the same
    // figure times ten, and mixing the two scales is how an overall of 68 ends
    // up in a column constrained to 10.
    weightedScore: weight === null ? null : (Number(score) * Number(weight)).toFixed(4),
    dataCompleteness: completeness,
    judgement: sheet.keyTakeaways,
    keyUpdate: sheet.rightOfReply,
    metrics,
  };
}

/**
 * Check a parsed workbook against the pillars the register holds.
 *
 * @param parsed The workbook, from {@link parseSciWorkbook}.
 * @param pillars Every pillar in the register.
 * @returns The pillars and readings worth writing, the overall score derived
 *   from them, and every complaint. A file with any error should write none
 *   of it; that call belongs to the caller.
 */
export function validateSciWorkbook(
  parsed: ParsedSciWorkbook,
  pillars: PillarEntry[],
): ValidatedSciWorkbook {
  const issues: MetricImportIssue[] = [...parsed.issues];
  const byName = new Map(pillars.map((p) => [normaliseLabel(p.name), p]));
  const byCode = new Map(pillars.map((p) => [p.code, p]));
  const seen = new Map<string, number>();
  const validated: ValidatedWorkbookPillar[] = [];

  parsed.pillars.forEach((sheet, index) => {
    const pillar = validatePillar(sheet, index + 1, byName, byCode, seen, issues);

    if (pillar) {
      validated.push(pillar);
    }
  });

  const duplicatePillar = validated.find(
    (pillar, index) =>
      validated.findIndex((other) => other.pillarId === pillar.pillarId) !== index,
  );
  const firstSheetFor = (pillar: ValidatedWorkbookPillar): string =>
    validated.find((other) => other.pillarId === pillar.pillarId)?.sheetName ?? '';

  if (duplicatePillar) {
    issues.push({
      severity: 'error',
      sheetName: duplicatePillar.sheetName,
      rowNumber: null,
      columnName: null,
      metricName: null,
      rawValue: quote(duplicatePillar.pillarCode),
      errorCode: 'DUPLICATE_PILLAR',
      message: `Sheet "${duplicatePillar.sheetName}" is for the same pillar as sheet "${firstSheetFor(duplicatePillar)}" ("${duplicatePillar.pillarCode}"), so one would overwrite the other`,
    });
  }

  const weighted = validated.filter((pillar) => pillar.weightedScore !== null);
  const overallScore =
    weighted.length === 0
      ? null
      : toScale(
          String(
            weighted.reduce((total, pillar) => total + Number(pillar.weightedScore), 0),
          ),
          2,
        );

  if (overallScore !== null && Number(overallScore) > 10) {
    issues.push({
      severity: 'error',
      sheetName: null,
      rowNumber: null,
      columnName: 'Pillar Weight',
      metricName: null,
      rawValue: overallScore,
      errorCode: 'WEIGHTS_OUT_OF_RANGE',
      message: `The pillar weights add up to more than one, so the overall score comes out at ${overallScore} on a scale of 10`,
    });
  }

  return {
    pillars: validated,
    overallScore,
    profile: {
      population: readPopulation(parsed.profile.population),
      gdpRand: readGdp(parsed.profile.municipalGdp),
      coreEconomicSectors: parsed.profile.coreEconomicSectors,
      websiteUrl: readWebsite(parsed.profile.website),
      reportDate: readReportDate(parsed.profile.lastUpdate, issues),
    },
    issues,
  };
}

/**
 * The profile block's population cell as a whole number.
 *
 * @returns The count, or null when the cell is absent or is not one. A bad
 *   population is not worth stopping an import of eighty readings over, so it
 *   is dropped rather than reported: the register keeps whatever it had.
 */
function readPopulation(text: string | null): number | null {
  const parsed = text === null ? null : readNumber(text);

  return parsed === null || Number(parsed) < 0 ? null : Math.round(Number(parsed));
}

/**
 * The profile block's "Last update" cell as an ISO date.
 *
 * A cell Excel holds as a date already arrives as `YYYY-MM-DD` from the
 * parser, so that is the only shape accepted. Typed text is refused rather
 * than handed to `Date.parse`, which reads "01/09/2026" as the ninth of
 * January. A refusal is a warning and not an error: the readings are still
 * worth importing, and the writer dates the headline by the import instead.
 *
 * @returns The date, or null when the cell is absent or is not one.
 */
function readReportDate(
  text: string | null,
  issues: MetricImportIssue[],
): string | null {
  if (text === null) {
    return null;
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());

  if (iso) {
    const [, year, month, day] = iso.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    // `Date.UTC` rolls 2026-02-30 over into March rather than refusing it.
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return text.trim();
    }
  }

  issues.push({
    severity: 'warning',
    sheetName: null,
    rowNumber: null,
    columnName: 'Last update',
    metricName: null,
    rawValue: quote(text),
    errorCode: 'UNREADABLE_REPORT_DATE',
    message:
      'Last update is not a date Excel recognises, so the report is dated by the day it was imported.',
  });

  return null;
}

/** The profile block's website, if it is one. `municipality.website_url` is varchar(255). */
function readWebsite(text: string | null): string | null {
  if (!text || !/^https?:\/\//i.test(text) || text.length > 255) {
    return null;
  }

  return text;
}
