import { Workbook, type CellValue, type Row, type Worksheet } from 'exceljs';
import type { MetricImportIssue } from '@social-contracts/shared/api-types';
import { BadRequestError } from '../errors/http-error';

/**
 * Reader for the SCI municipal intelligence workbook.
 *
 * The file is a dashboard rather than a table: one summary sheet, then one
 * sheet per pillar carrying that pillar's weight, its score, and the metric
 * rows underneath. Nothing about it fits the flat `metric_code,value` shape
 * `metric-import.parser.ts` reads, which is why this is a separate reader
 * rather than another set of header aliases.
 *
 * Everything is located by label, never by cell address. The prototype puts
 * the metric table at row 9 and the pillar weight at B2, and both have moved
 * once already; a reader pinned to those addresses fails silently, importing
 * a heading as a metric name, rather than saying it could not find the table.
 */

/** Columns beyond this are padding. The widest sheet uses fifteen. */
const MAX_COLUMN = 40;

/** Rows scanned for a label before giving up on a sheet. */
const MAX_ROW = 200;

/**
 * Excel's error literals.
 *
 * A broken formula reaches this reader two ways. ExcelJS hands back an error
 * object when it can, but a cached result is just the text Excel last showed,
 * so `#REF!` arrives as the four characters. The prototype's Score Note column
 * is the live example: its lookup sheet was removed from the file, so every
 * one of the eighty rows carries `#REF!`. Stored, that reads as a score note
 * saying "#REF!" on every metric in the product.
 */
const ERROR_LITERALS = new Set([
  '#REF!',
  '#VALUE!',
  '#N/A',
  '#DIV/0!',
  '#NAME?',
  '#NULL!',
  '#NUM!',
  '#SPILL!',
  '#CALC!',
  '#GETTING_DATA',
]);

/** One metric row from a pillar sheet, every cell still as it was written. */
export interface SciWorkbookMetric {
  /** As the sheet numbers it, so a complaint can be quoted back to the uploader. */
  rowNumber: number;
  name: string;
  /** The star column: a metric CoGTA reports on in its own right. */
  isCogtaPriority: boolean;
  rawValue: string;
  /** The workbook's own wording: `%`, `count material`, `evidence tests met /10`. */
  unitLabel: string;
  /** What Excel last cached for `Score /10`. Compared, never stored. */
  score: string;
  /**
   * The `Score /10` formula, without its `=`. Empty when the cell holds a
   * typed number or nothing at all.
   */
  scoreFormula: string;
  /**
   * Where this row's raw value sits, `C10`, for checking that the score
   * formula reads it. Empty when the sheet has no raw value column.
   */
  rawValueCell: string;
  assessment: string;
  scoreNote: string;
  weightWithinPillar: string;
  effectiveWeight: string;
  primarySource: string;
  /** `AVAILABLE`, or whatever the analyst wrote. Mapped to a data status later. */
  dataStatus: string;
  reportingPeriod: string;
  evidenceReference: string;
  methodologyVersion: string;
  weightRationale: string;
}

/** One pillar sheet: its summary block, its metrics, and its two prose sections. */
export interface SciWorkbookPillar {
  sheetName: string;
  /** The sheet's own title in A1, which is what the summary sheet lists it as. */
  name: string;
  weight: string;
  score: string;
  weightedContribution: string;
  dataCompleteness: string;
  metrics: SciWorkbookMetric[];
  rightOfReply: string | null;
  keyTakeaways: string | null;
}

/** The profile block on the summary sheet. Every field is optional. */
export interface SciWorkbookProfile {
  municipality: string | null;
  province: string | null;
  population: string | null;
  municipalGdp: string | null;
  coreEconomicSectors: string | null;
  lastUpdate: string | null;
  website: string | null;
}

export interface ParsedSciWorkbook {
  profile: SciWorkbookProfile;
  pillars: SciWorkbookPillar[];
  /** Sheet-level warnings. Judgements about the values happen later. */
  issues: MetricImportIssue[];
}

/**
 * Turn any cell ExcelJS can hand back into plain text.
 *
 * The one that matters is the formula cell. Every score, weight and
 * assessment in this workbook is computed, so the cached `result` is the
 * reading and the `formula` is of no interest. A formula ExcelJS hands back
 * as an error object reads as empty; one whose cached result is the error's
 * text is caught a layer up, in {@link at}, against {@link ERROR_LITERALS}.
 */
function cellText(value: CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'object') {
    if ('richText' in value) {
      return value.richText.map((part) => part.text).join('');
    }
    if ('error' in value) {
      return '';
    }
    if ('result' in value) {
      return value.result === undefined || value.result === null
        ? ''
        : cellText(value.result as CellValue);
    }
    if ('text' in value) {
      return String(value.text);
    }
    return '';
  }

  return String(value);
}

/** One cell of a sheet, trimmed, with a broken formula read as empty. */
function at(sheet: Worksheet, row: number, column: number): string {
  const text = cellText(sheet.getRow(row).getCell(column).value).trim();

  return ERROR_LITERALS.has(text) ? '' : text;
}

/**
 * Reduce a label to something two people typing it would agree on.
 *
 * Ampersands become `and` and every run of punctuation becomes a single
 * space, so `Procurement & SCM`, `Procurement and S.C.M.` and
 * `PROCUREMENT & SCM` are one label. That is what lets the pillar sheets be
 * matched to the pillars in the database without a lookup table of every
 * spelling anyone has used.
 */
export function normaliseLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Find the first row whose column A carries one of these labels.
 *
 * @returns The row number, or null when no row matches.
 */
function findRow(sheet: Worksheet, labels: string[]): number | null {
  const wanted = new Set(labels.map(normaliseLabel));

  for (let row = 1; row <= MAX_ROW; row += 1) {
    if (wanted.has(normaliseLabel(at(sheet, row, 1)))) {
      return row;
    }
  }

  return null;
}

/** The value beside a labelled row, or an empty string when the label is absent. */
function valueBeside(sheet: Worksheet, labels: string[]): string {
  const row = findRow(sheet, labels);

  return row === null ? '' : at(sheet, row, 2);
}

/**
 * The banner rows this workbook uses to separate sections.
 *
 * A banner is a merged run of identical text, so column A and column B read
 * the same. That is the only structural signal the file gives for where the
 * metric table stops, and it is more reliable than a blank row: the prototype
 * leaves no blank line between the last metric and `A. Right of Reply`.
 */
function isBanner(sheet: Worksheet, row: number): boolean {
  const first = at(sheet, row, 1);

  return first !== '' && first === at(sheet, row, 2);
}

/** Where the metric table's columns sit, by the header text above them. */
type ColumnMap = Partial<Record<keyof SciWorkbookMetric, number>>;

/**
 * The formula in a cell, or an empty string when it holds a plain value.
 *
 * `cell.formula` rather than the value's own `formula` field, because only
 * the first cell of a filled-down block carries its formula text. The rest
 * reference it as a shared formula, and ExcelJS translates that onto the
 * cell's own row only through this getter: read the value instead and row 15
 * arrives with no formula at all.
 */
function formulaAt(sheet: Worksheet, row: number, column: number | undefined): string {
  if (column === undefined) {
    return '';
  }

  return sheet.getRow(row).getCell(column).formula ?? '';
}

/**
 * Header spellings for each column of the metric table.
 *
 * The first entry of each list is the prototype's own wording. The rest are
 * what the same column was called in an earlier revision of the file, which
 * is cheaper to keep than to ask an analyst to rename a column before every
 * upload: a workbook edited by hand to satisfy an importer is a workbook with
 * a typo in it.
 */
const METRIC_COLUMNS: { key: keyof SciWorkbookMetric; headers: string[] }[] = [
  { key: 'name', headers: ['metric', 'metric name', 'indicator'] },
  { key: 'isCogtaPriority', headers: ['cogta', 'cogta priority'] },
  { key: 'rawValue', headers: ['raw value', 'value', 'reading'] },
  { key: 'unitLabel', headers: ['unit', 'units'] },
  { key: 'score', headers: ['score 10', 'score', 'sci score 10'] },
  { key: 'assessment', headers: ['assessment', 'rating'] },
  {
    key: 'scoreNote',
    headers: ['score note specification', 'score note', 'score specification'],
  },
  {
    key: 'weightWithinPillar',
    headers: ['metric weight within pillar', 'metric weight', 'weight within pillar'],
  },
  {
    key: 'effectiveWeight',
    headers: ['effective sci weight', 'effective weight', 'sci weight'],
  },
  {
    key: 'primarySource',
    headers: ['primary data source s', 'primary data source', 'data source', 'source'],
  },
  { key: 'dataStatus', headers: ['data status', 'status', 'availability'] },
  { key: 'reportingPeriod', headers: ['reporting period', 'period'] },
  {
    key: 'evidenceReference',
    headers: ['evidence reference', 'evidence ref', 'reference'],
  },
  { key: 'methodologyVersion', headers: ['methodology version', 'methodology'] },
  { key: 'weightRationale', headers: ['weight rationale', 'rationale'] },
];

/** Every accepted header spelling, pointing at the column it names. */
const HEADER_LOOKUP = new Map<string, keyof SciWorkbookMetric>(
  METRIC_COLUMNS.flatMap(({ key, headers }) =>
    headers.map((header) => [normaliseLabel(header), key] as const),
  ),
);

/**
 * Locate the metric table's header row and read its columns.
 *
 * The header is found by its first cell rather than by position, and the
 * columns by their text rather than by order, so inserting a column in the
 * middle of the sheet moves nothing here.
 *
 * @returns The header row number and where each known column sits, or null
 *   when the sheet has no metric table at all.
 */
function findMetricTable(
  sheet: Worksheet,
): { headerRow: number; columns: ColumnMap } | null {
  const headerRow = findRow(sheet, ['metric', 'metric name', 'indicator']);

  if (headerRow === null) {
    return null;
  }

  const columns: ColumnMap = {};

  for (let column = 1; column <= MAX_COLUMN; column += 1) {
    const key = HEADER_LOOKUP.get(normaliseLabel(at(sheet, headerRow, column)));

    // First spelling wins. A repeated header is the workbook's own duplicate
    // and the left-hand one is the populated column in every file seen.
    if (key && columns[key] === undefined) {
      columns[key] = column;
    }
  }

  return { headerRow, columns };
}

/** Read one metric row through the column map, every cell trimmed. */
function readMetricRow(
  sheet: Worksheet,
  row: number,
  columns: ColumnMap,
): SciWorkbookMetric {
  const text = (key: keyof SciWorkbookMetric): string => {
    const column = columns[key];

    return column === undefined ? '' : at(sheet, row, column);
  };

  return {
    rowNumber: row,
    name: text('name'),
    // Any mark in the column means flagged. The prototype uses a star, and
    // testing for that character exactly would turn a tick or an X into "not
    // a priority" rather than into a question.
    isCogtaPriority: text('isCogtaPriority') !== '',
    rawValue: text('rawValue'),
    unitLabel: text('unitLabel'),
    score: text('score'),
    scoreFormula: formulaAt(sheet, row, columns.score),
    rawValueCell:
      columns.rawValue === undefined
        ? ''
        : sheet.getRow(row).getCell(columns.rawValue).address,
    assessment: text('assessment'),
    scoreNote: text('scoreNote'),
    weightWithinPillar: text('weightWithinPillar'),
    effectiveWeight: text('effectiveWeight'),
    primarySource: text('primarySource'),
    dataStatus: text('dataStatus'),
    reportingPeriod: text('reportingPeriod'),
    evidenceReference: text('evidenceReference'),
    methodologyVersion: text('methodologyVersion'),
    weightRationale: text('weightRationale'),
  };
}

/**
 * A lettered section heading: `A. Right of Reply`, `B. Key Takeaways`.
 *
 * This is what ends a prose section, not {@link isBanner}. The prose is
 * merged across the sheet exactly as the heading above it is, so "is this row
 * merged" cannot tell the two apart and a reader using it stops before
 * reading a single line of the paragraph it was sent for.
 */
function isSectionHeading(text: string): boolean {
  return /^[A-Za-z][.)]\s/.test(text);
}

/**
 * The prose under a section heading, as one paragraph.
 *
 * The workbook writes these as several merged rows, and a reader that took
 * only the first would lose half the analyst's paragraph. Consecutive
 * identical lines are collapsed, because a merged block repeats its own text
 * on every row it spans.
 *
 * @returns The joined text, or null when the section is absent or empty.
 */
function sectionBody(sheet: Worksheet, labels: string[]): string | null {
  const start = findRow(sheet, labels);

  if (start === null) {
    return null;
  }

  const lines: string[] = [];

  for (let row = start + 1; row <= MAX_ROW; row += 1) {
    const text = at(sheet, row, 1);

    // A blank row is the spacing before the next heading, and a heading is
    // the next section. Either way this one has ended.
    if (text === '' || isSectionHeading(text)) {
      break;
    }

    if (text !== lines[lines.length - 1]) {
      lines.push(text);
    }
  }

  return lines.length === 0 ? null : lines.join('\n\n');
}

/**
 * Read one pillar sheet.
 *
 * @param issues Appended to, rather than returned, so one malformed sheet
 *   leaves a warning behind instead of stopping the other seven.
 * @returns The pillar, or null when the sheet has no metric table under its
 *   summary block and so is not a pillar sheet at all.
 */
function readPillarSheet(
  sheet: Worksheet,
  issues: MetricImportIssue[],
): SciWorkbookPillar | null {
  const table = findMetricTable(sheet);

  if (!table) {
    issues.push({
      severity: 'warning',
      sheetName: sheet.name,
      rowNumber: null,
      columnName: null,
      metricName: null,
      rawValue: null,
      errorCode: 'SHEET_NOT_READ',
      message: `Sheet "${sheet.name}" has a pillar weight but no metric table under it, so it was skipped`,
    });

    return null;
  }

  const metrics: SciWorkbookMetric[] = [];

  for (let row = table.headerRow + 1; row <= MAX_ROW; row += 1) {
    if (isBanner(sheet, row)) {
      break;
    }

    const metric = readMetricRow(sheet, row, table.columns);

    // A blank name with cells beside it is a spacer or a subtotal, not a
    // metric, and there is nothing to key a reading on either way.
    if (metric.name !== '') {
      metrics.push(metric);
    }
  }

  return {
    sheetName: sheet.name,
    // A1 is the pillar's full name; the tab is an abbreviation of it.
    name: at(sheet, 1, 1) || sheet.name,
    weight: valueBeside(sheet, ['pillar weight', 'weight']),
    score: valueBeside(sheet, ['pillar score 10', 'pillar score']),
    weightedContribution: valueBeside(sheet, [
      'weighted contribution 100',
      'weighted contribution',
    ]),
    dataCompleteness: valueBeside(sheet, ['data completeness', 'completeness']),
    metrics,
    rightOfReply: sectionBody(sheet, ['a right of reply', 'right of reply']),
    keyTakeaways: sectionBody(sheet, ['b key takeaways', 'key takeaways']),
  };
}

/** Labels the profile block uses, and the field each fills. */
const PROFILE_FIELDS: { key: keyof SciWorkbookProfile; labels: string[] }[] = [
  { key: 'municipality', labels: ['municipality'] },
  { key: 'province', labels: ['province'] },
  { key: 'population', labels: ['population'] },
  { key: 'municipalGdp', labels: ['municipal gdp', 'gdp'] },
  { key: 'coreEconomicSectors', labels: ['core economic sectors', 'economic sectors'] },
  { key: 'lastUpdate', labels: ['last update', 'last updated'] },
  { key: 'website', labels: ['website', 'url'] },
];

/** Read the profile block off the summary sheet. */
function readProfile(sheet: Worksheet | undefined): SciWorkbookProfile {
  const profile: SciWorkbookProfile = {
    municipality: null,
    province: null,
    population: null,
    municipalGdp: null,
    coreEconomicSectors: null,
    lastUpdate: null,
    website: null,
  };

  if (!sheet) {
    return profile;
  }

  for (const { key, labels } of PROFILE_FIELDS) {
    const value = valueBeside(sheet, labels);

    if (value !== '') {
      profile[key] = value;
    }
  }

  return profile;
}

/** A sheet is a pillar sheet when it states its own weight. */
function isPillarSheet(sheet: Worksheet): boolean {
  return findRow(sheet, ['pillar weight']) !== null;
}

/**
 * Does this workbook look like an SCI dashboard?
 *
 * One pillar sheet is enough. The summary sheet is not required: it carries
 * the profile and nothing that is not also stated on the sheets themselves,
 * and a file exported without it should still import its metrics.
 */
export function isSciWorkbook(workbook: Workbook): boolean {
  return workbook.worksheets.some(isPillarSheet);
}

/**
 * Open an uploaded xlsx.
 *
 * Shared with the flat reader so a file that is not a spreadsheet at all
 * fails once, with the same message, whichever shape it was going to be read
 * as.
 *
 * @throws BadRequestError When the bytes are not a workbook.
 */
export async function openWorkbook(buffer: Buffer): Promise<Workbook> {
  const workbook = new Workbook();

  try {
    // ExcelJS declares a `Buffer` of its own that a Node Buffer does not
    // satisfy structurally. Only the declaration disagrees; the runtime has
    // taken a Node Buffer since v4.
    await workbook.xlsx.load(
      buffer as unknown as Parameters<Workbook['xlsx']['load']>[0],
    );
  } catch {
    throw new BadRequestError('That file could not be opened as a spreadsheet');
  }

  return workbook;
}

/**
 * Read an SCI dashboard workbook into the pillars and readings it states.
 *
 * Nothing here knows what a pillar is in the database, what a valid score is,
 * or which municipality this belongs to. It turns a workbook into a shape,
 * and every judgement about the contents happens in
 * `sci-workbook.validate.ts`, against the register.
 *
 * @param workbook Already opened, because the caller has to look at it to
 *   decide which reader to use.
 * @returns The profile block, every pillar sheet in workbook order, and any
 *   complaint about the file's shape.
 * @throws BadRequestError When not one sheet holds a metric table, which
 *   means this is not the workbook it was taken for and there is nothing to
 *   record an import against.
 */
export function parseSciWorkbook(workbook: Workbook): ParsedSciWorkbook {
  const issues: MetricImportIssue[] = [];
  const pillars: SciWorkbookPillar[] = [];

  for (const sheet of workbook.worksheets) {
    if (isPillarSheet(sheet)) {
      const pillar = readPillarSheet(sheet, issues);

      if (pillar) {
        pillars.push(pillar);
      }
    }
  }

  if (pillars.length === 0) {
    throw new BadRequestError(
      'That workbook has no pillar sheets: each one needs a "Pillar Weight" row and a metric table under it',
    );
  }

  // The summary sheet is the one that states no pillar weight of its own.
  const summary = workbook.worksheets.find((sheet) => !isPillarSheet(sheet));

  return { profile: readProfile(summary), pillars, issues };
}

/**
 * Every metric row across every pillar, as a flat count.
 *
 * `dataset_import.row_count` is a count of rows read, and the pillar sheets
 * are where the rows are.
 */
export function countMetricRows(parsed: ParsedSciWorkbook): number {
  return parsed.pillars.reduce((total, pillar) => total + pillar.metrics.length, 0);
}

/** Exported for the sheet reader's own tests, which build worksheets by hand. */
export const internals = { cellText, isBanner, findMetricTable, sectionBody };

export type { Row, Worksheet };
