import type { MetricImportIssue } from '@social-contracts/shared/api-types';
import type { ParsedMetricRow } from './metric-import.parser';

/** What the catalogue tells the validator about one metric. */
export interface CatalogueEntry {
  id: string;
  isActive: boolean;
}

/** A row that passed every check, in the shape `metric_value` wants. */
export interface ValidatedMetricValue {
  rowNumber: number;
  metricCode: string;
  metricDefinitionId: string;
  /** Kept as text: `numeric` columns take strings, and nothing is rounded on the way in. */
  rawValue: string | null;
  score: string | null;
  dataStatus: string;
  basis: string;
  evidenceText: string | null;
  interpretation: string | null;
  sourceReference: string | null;
}

/** Mirrors chk_metric_value_status. */
const DATA_STATUSES = ['reported', 'not_available', 'not_applicable'];

/** Mirrors chk_metric_value_basis. */
const BASES = ['actual', 'backcast', 'estimate'];

/**
 * `raw_value` is `numeric(18, 4)`, so fourteen digits sit to the left of the
 * point. A larger number is refused here rather than in Postgres, where it
 * arrives as a 500 with a message about numeric field overflow that tells the
 * uploader nothing about which row to fix.
 */
const MAX_RAW_MAGNITUDE = 1e14;

/**
 * The scale of `score`, which is `numeric(4, 2)`.
 *
 * `raw_value` has one too and deliberately does not use it: the only thing
 * guarding that column is a magnitude check, which rounding at the fourth
 * decimal place cannot move.
 */
const SCORE_SCALE = 2;

/**
 * Read a cell as a number.
 *
 * Spaces are dropped because spreadsheets group digits with them. `\s` covers
 * the non-breaking space too, which is the one that actually arrives from a
 * pasted cell and the one that is invisible in a diff. Commas are refused outright: `1,234` is a thousand
 * separator to one person and a decimal point to another, and guessing wrong
 * is a silent factor of a thousand.
 *
 * @returns The text to store, or a reason it cannot be stored.
 */
function readNumber(
  text: string,
): { ok: true; value: number; text: string } | { ok: false; reason: string } {
  const cleaned = text.replace(/\s/g, '');

  if (cleaned.includes(',')) {
    return {
      ok: false,
      reason:
        'Write numbers with a dot for the decimal point and no thousand separators',
    };
  }

  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    return { ok: false, reason: 'Not a number' };
  }

  return { ok: true, value: Number(cleaned), text: cleaned };
}

/**
 * Check every row against the metric catalogue and the column constraints on
 * `metric_value`.
 *
 * The constraints are repeated here rather than left to Postgres on purpose.
 * The database can only refuse the whole statement, and the point of an
 * upload is to be told which row is wrong and why.
 *
 * Pure, and deliberately so: the catalogue is passed in rather than read, so
 * the rules can be tested without a database.
 *
 * @param rows Rows from {@link parseMetricFile}.
 * @param catalogue Every metric code the API knows, lower-cased.
 * @param sheetName Stamped on every complaint so the uploader knows which tab
 *   to open. Null for a CSV.
 * @returns The values worth writing and every complaint. A file with any
 *   error should write none of them; that call belongs to the caller.
 */
export function validateMetricRows(
  rows: ParsedMetricRow[],
  catalogue: Map<string, CatalogueEntry>,
  sheetName: string | null = null,
): { values: ValidatedMetricValue[]; issues: MetricImportIssue[] } {
  const values: ValidatedMetricValue[] = [];
  const issues: MetricImportIssue[] = [];
  const seenCodes = new Map<string, number>();

  for (const row of rows) {
    const { rowNumber, cells } = row;

    /** Record a complaint and, by returning false, drop the row. */
    const reject = (
      errorCode: MetricImportIssue['errorCode'],
      columnName: string | null,
      rawValue: string | null,
      message: string,
    ): false => {
      issues.push({
        severity: 'error',
        sheetName,
        rowNumber,
        columnName,
        metricName: cells.metric_code ?? null,
        rawValue,
        errorCode,
        message,
      });
      return false;
    };

    const code = (cells.metric_code ?? '').toLowerCase();

    if (code === '') {
      reject('MISSING_METRIC_CODE', 'metric_code', null, 'This row names no metric');
      continue;
    }

    const firstSeenAt = seenCodes.get(code);
    if (firstSeenAt !== undefined) {
      reject(
        'DUPLICATE_METRIC',
        'metric_code',
        code,
        `Already given on row ${firstSeenAt}. One reading per metric per period.`,
      );
      continue;
    }
    seenCodes.set(code, rowNumber);

    const metric = catalogue.get(code);

    if (!metric) {
      reject('UNKNOWN_METRIC', 'metric_code', code, `No metric has the code "${code}"`);
      continue;
    }

    if (!metric.isActive) {
      reject(
        'INACTIVE_METRIC',
        'metric_code',
        code,
        `"${code}" has been retired from the catalogue and no longer takes readings`,
      );
      continue;
    }

    let rawValue: string | null = null;
    if (cells.raw_value !== undefined) {
      const parsed = readNumber(cells.raw_value);

      if (!parsed.ok) {
        reject('INVALID_NUMBER', 'raw_value', cells.raw_value, parsed.reason);
        continue;
      }

      if (Math.abs(parsed.value) >= MAX_RAW_MAGNITUDE) {
        reject(
          'NUMBER_TOO_LARGE',
          'raw_value',
          cells.raw_value,
          'Too large to store: the column holds fourteen digits before the decimal point',
        );
        continue;
      }

      rawValue = parsed.text;
    }

    let score: string | null = null;
    if (cells.score !== undefined) {
      const parsed = readNumber(cells.score);

      if (!parsed.ok) {
        reject('INVALID_NUMBER', 'score', cells.score, parsed.reason);
        continue;
      }

      // Judged as the column will hold it, not as the cell wrote it. Both
      // client workbooks compute their scores, and a formula that should come
      // out at exactly 10 hands over 10.000000000000002 often enough to
      // matter. Against the raw float that is a rejected row telling an
      // analyst "Scores run from 0 to 10" beside a cell reading 10; rounded to
      // the scale Postgres will round it to anyway, it is a 10.
      const stored = Number(parsed.value.toFixed(SCORE_SCALE));

      if (stored < 0 || stored > 10) {
        reject('SCORE_OUT_OF_RANGE', 'score', cells.score, 'Scores run from 0 to 10');
        continue;
      }

      score = parsed.text;
    }

    const dataStatus = (cells.data_status ?? 'reported').toLowerCase();
    if (!DATA_STATUSES.includes(dataStatus)) {
      reject(
        'INVALID_DATA_STATUS',
        'data_status',
        cells.data_status ?? null,
        `Use one of ${DATA_STATUSES.join(', ')}`,
      );
      continue;
    }

    const basis = (cells.basis ?? 'actual').toLowerCase();
    if (!BASES.includes(basis)) {
      reject(
        'INVALID_BASIS',
        'basis',
        cells.basis ?? null,
        `Use one of ${BASES.join(', ')}`,
      );
      continue;
    }

    const evidenceText = cells.evidence_text ?? null;

    // chk_metric_value_reported_has_value, checked here so the uploader is
    // told which row is empty instead of the whole statement failing.
    if (
      dataStatus === 'reported' &&
      score === null &&
      rawValue === null &&
      evidenceText === null
    ) {
      reject(
        'NO_READING',
        null,
        null,
        'A reported row needs a score, a raw value or some evidence. Use data_status=not_available for a gap.',
      );
      continue;
    }

    values.push({
      rowNumber,
      metricCode: code,
      metricDefinitionId: metric.id,
      rawValue,
      score,
      dataStatus,
      basis,
      evidenceText,
      interpretation: cells.interpretation ?? null,
      sourceReference: cells.source_reference ?? null,
    });
  }

  return { values, issues };
}
