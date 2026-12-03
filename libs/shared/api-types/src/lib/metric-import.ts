/**
 * Uploading a spreadsheet of metric readings for one municipality.
 *
 * The request is `multipart/form-data` on
 * `POST /api/admin/municipalities/:code/metrics/import`, carrying the file in
 * `file` and the first and last day it covers, inclusive, in `periodStart`
 * and `periodEnd` (`YYYY-MM-DD`).
 *
 * Two shapes go through that one endpoint. See {@link MetricImportFormat}.
 */

/**
 * The largest spreadsheet the import routes accept, in bytes.
 *
 * Shared so the admin dialogs refuse a file before it goes over the wire
 * rather than after: the API is the gate, the dialogs only save a wasted
 * upload. A hundred metrics with a sentence of evidence each is a few tens of
 * kilobytes, so this is generous.
 */
export const METRIC_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The filename endings an import may carry, lower case and with the dot.
 *
 * `.xlsm` is here because the client's workbooks arrive macro-enabled. The
 * macros are never run: ExcelJS reads the cells and nothing else. No `.xls`,
 * which is a different binary format ExcelJS cannot open at all.
 */
export const METRIC_IMPORT_EXTENSIONS = ['.xlsx', '.xlsm', '.csv'] as const;

/**
 * Which shape the uploaded file turned out to be.
 *
 * `flat` is a single sheet of `metric_code,value` rows, which is what a CSV
 * and the older client workbooks are. `sci_workbook` is the SCI municipal
 * intelligence dashboard: a summary sheet and one sheet per pillar, carrying
 * the pillar scores and weights as well as the readings.
 *
 * Detected from the file rather than asked for in the request. An admin
 * uploading a workbook should not have to tell the API which kind it is, and
 * a wrong answer would be read as the other shape and rejected row by row.
 */
export const METRIC_IMPORT_FORMATS = ['flat', 'sci_workbook'] as const;

export type MetricImportFormat = (typeof METRIC_IMPORT_FORMATS)[number];

/**
 * The columns a file may carry. `metric_code` is the only one that must be
 * present; a file with nothing else is a list of metrics with no readings,
 * which is rejected row by row rather than up front.
 *
 * Headers are matched case insensitively, and spaces and hyphens are read as
 * underscores, so `Metric Code` and `metric-code` both land here. The common
 * short forms (`code`, `value`, `status`, `evidence`, `source`) are accepted
 * as aliases, because that is what the client workbooks already use.
 */
export const METRIC_IMPORT_COLUMNS = [
  'metric_code',
  'raw_value',
  'score',
  'data_status',
  'basis',
  'evidence_text',
  'interpretation',
  'source_reference',
] as const;

export type MetricImportColumn = (typeof METRIC_IMPORT_COLUMNS)[number];

/**
 * Why a row or a column was refused. Stable, so an admin screen can group by
 * code and offer a fix rather than printing prose.
 */
export const METRIC_IMPORT_ISSUE_CODES = [
  'UNKNOWN_COLUMN',
  'MISSING_METRIC_CODE',
  'UNKNOWN_METRIC',
  'INACTIVE_METRIC',
  'DUPLICATE_METRIC',
  'INVALID_NUMBER',
  'NUMBER_TOO_LARGE',
  'SCORE_OUT_OF_RANGE',
  'INVALID_DATA_STATUS',
  'INVALID_BASIS',
  'NO_READING',
  // The five below can only come from an SCI workbook, which has pillars and
  // sheets where the flat format has neither.
  'SHEET_NOT_READ',
  'UNKNOWN_PILLAR',
  'DUPLICATE_PILLAR',
  'INVALID_PILLAR_SCORE',
  'WEIGHTS_OUT_OF_RANGE',
  // A workbook's scores are derived from its raw values by the formula in
  // each row's Score /10 cell, so these four are about that formula.
  'NO_SCORE_FORMULA',
  'UNREADABLE_SCORE_FORMULA',
  'RAW_VALUE_NOT_SCORED',
  'SCORE_FORMULA_MISMATCH',
  // The summary sheet's "Last update", which dates the headline.
  'UNREADABLE_REPORT_DATE',
] as const;

export type MetricImportIssueCode = (typeof METRIC_IMPORT_ISSUE_CODES)[number];

/**
 * One complaint about the uploaded file.
 *
 * A `warning` never stops an import; an `error` stops the whole file. Both are
 * kept on `dataset_import_error` so a later `GET /admin/imports/:id` can show
 * what happened long after the response has gone.
 */
export interface MetricImportIssue {
  severity: 'error' | 'warning';
  /**
   * The worksheet the complaint is about, as its tab is titled.
   *
   * An SCI workbook has eight pillar sheets and every one of them has a row
   * 14, so a row number without this sends somebody hunting through all
   * eight. Null for a CSV, which has no sheets, and for a complaint about the
   * workbook as a whole, such as weights that add up to more than one.
   */
  sheetName: string | null;
  /**
   * Row number as the spreadsheet shows it, header included, so row 2 is the
   * first reading. Null for something wrong with a whole sheet or file.
   */
  rowNumber: number | null;
  /** The column heading the offending cell sits under. */
  columnName: string | null;
  /**
   * The metric the row is for: its name on an SCI workbook, its
   * `metric_code` on a flat file. Null when the complaint is not about one
   * metric, or when the row names none.
   */
  metricName: string | null;
  /** The offending cell as it was written, trimmed and truncated. */
  rawValue: string | null;
  errorCode: MetricImportIssueCode;
  message: string;
}

/**
 * `applied` means every row was written. `rejected` means not one was.
 *
 * There is no partial state on purpose: half a municipality's metrics, with
 * no record in the UI of which half, is worse than a file that has to be
 * corrected and sent again.
 */
export type MetricImportStatus = 'applied' | 'rejected';

/**
 * What an SCI workbook wrote, beyond the metric readings.
 *
 * Null on a `flat` import, which carries no pillar scores and no overall: that
 * file is a list of readings and nothing else.
 */
export interface MetricImportScores {
  /** The published overall, 0 to 10, as the weighted sum of the pillars. */
  overallScore: number | null;
  /** One entry per pillar sheet that was written. */
  pillars: {
    code: string;
    name: string;
    score: number;
    weightApplied: number | null;
    dataCompleteness: number | null;
    metricCount: number;
  }[];
}

export interface MetricImportResponse {
  /** `dataset_import.id`. Recorded for both outcomes. */
  importId: string;
  status: MetricImportStatus;
  /** Which reader handled the file. */
  format: MetricImportFormat;
  municipality: { code: string; name: string };
  /**
   * The period the dates were filed under. A financial year, calendar year or
   * month keeps its usual label (`2024/25`); any other range is labelled by
   * its dates.
   */
  period: { id: string; label: string; start: string; end: string };
  /**
   * The periods whose data for this municipality the upload replaced, because
   * their dates overlap its own. The replaced rows are kept but no longer
   * read. Empty for a first upload and for a rejected one, and includes
   * `period` itself when the same dates were uploaded before.
   */
  supersededPeriods: { id: string; label: string; start: string; end: string }[];
  sourceFilename: string | null;
  /** Data rows read, excluding the header. */
  rowCount: number;
  /** Values written. Zero when `status` is `rejected`. */
  acceptedRowCount: number;
  rejectedRowCount: number;
  warningCount: number;
  /**
   * The issues, worst first, capped so one bad file cannot return a megabyte
   * of complaints. Every issue is stored regardless of this cap.
   */
  issues: MetricImportIssue[];
  /** True when `issues` was cut short. */
  truncated: boolean;
  /**
   * The pillar and overall scores an SCI workbook carried. Null for a `flat`
   * file, and null for any rejected import, which writes nothing.
   */
  scores: MetricImportScores | null;
}
