import { parse } from 'csv-parse/sync';
import type { CellValue, Row, Workbook } from 'exceljs';
import type {
  MetricImportColumn,
  MetricImportIssue,
} from '@social-contracts/shared/api-types';
import { BadRequestError } from '../errors/http-error';

/**
 * One data row, already mapped from whatever the header said onto the columns
 * this importer knows. Missing columns are simply absent.
 */
export interface ParsedMetricRow {
  /** As the spreadsheet numbers it, so it can be quoted back to the uploader. */
  rowNumber: number;
  cells: Partial<Record<MetricImportColumn, string>>;
}

export interface ParsedMetricFile {
  /** The worksheet the rows came from. Null for a CSV, which has none. */
  sheetName: string | null;
  rows: ParsedMetricRow[];
  /** Header-level warnings. Row-level checks happen later, against the catalogue. */
  issues: MetricImportIssue[];
}

/** How much of an offending cell is quoted back in an issue. */
const MAX_RAW_VALUE_LENGTH = 120;

/**
 * Header spellings accepted for each column.
 *
 * The aliases are not politeness. Both client workbooks label the first column
 * `Code` and the reading `Value`, and asking an analyst to rename columns
 * before every upload is how files get edited by hand and corrupted.
 */
const COLUMN_ALIASES: Record<string, MetricImportColumn> = {
  metric_code: 'metric_code',
  code: 'metric_code',
  metric: 'metric_code',
  raw_value: 'raw_value',
  value: 'raw_value',
  raw: 'raw_value',
  score: 'score',
  data_status: 'data_status',
  status: 'data_status',
  basis: 'basis',
  evidence_text: 'evidence_text',
  evidence: 'evidence_text',
  interpretation: 'interpretation',
  source_reference: 'source_reference',
  source: 'source_reference',
};

/**
 * Reduce a header cell to its canonical form.
 *
 * Case, surrounding space, and the choice between a space, a hyphen and an
 * underscore are all things that differ between two people typing the same
 * header, and none of them change what the column means.
 */
function normaliseHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

/**
 * Turn any cell ExcelJS can hand back into plain text.
 *
 * Numbers, dates, formulas and rich text all arrive as different shapes, and
 * a naive `String(value)` turns half of them into `[object Object]`. The one
 * that matters most is the formula cell: a workbook that computes its scores
 * hands over `{ formula, result }`, and the result is the reading.
 */
function cellText(value: CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'object') {
    if ('richText' in value) {
      return value.richText.map((part) => part.text).join('');
    }
    if ('text' in value) {
      return String(value.text);
    }
    if ('result' in value) {
      return value.result === undefined || value.result === null
        ? ''
        : cellText(value.result as CellValue);
    }
    if ('error' in value) {
      return String(value.error);
    }
    return '';
  }

  return String(value);
}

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
 * Map a header row onto known columns.
 *
 * @returns The column each position holds, `null` for one that is not
 *   recognised, plus a warning per unrecognised header.
 * @throws BadRequestError When `metric_code` is missing. Without it there is
 *   nothing to key a reading on, so this is not a file of metric readings and
 *   there is no point recording an import for it.
 */
function mapHeader(
  header: string[],
  sheetName: string | null,
): {
  columns: (MetricImportColumn | null)[];
  issues: MetricImportIssue[];
} {
  const issues: MetricImportIssue[] = [];
  const seen = new Set<MetricImportColumn>();

  const columns = header.map((cell) => {
    const key = normaliseHeader(cell);
    const column = COLUMN_ALIASES[key];

    if (!column || seen.has(column)) {
      // A repeated column is reported the same way as an unknown one: the
      // first wins, and the uploader is told the second was ignored.
      if (cell.trim() !== '') {
        issues.push({
          severity: 'warning',
          sheetName,
          rowNumber: 1,
          columnName: quote(cell),
          metricName: null,
          rawValue: null,
          errorCode: 'UNKNOWN_COLUMN',
          message: `Column "${cell.trim()}" is not one this importer reads, so it was ignored`,
        });
      }
      return null;
    }

    seen.add(column);
    return column;
  });

  if (!seen.has('metric_code')) {
    throw new BadRequestError(
      'The first row must name the columns, and one of them must be metric_code',
    );
  }

  return { columns, issues };
}

/** Assemble data rows, dropping any that are entirely blank. */
function toRows(
  grid: { rowNumber: number; cells: string[] }[],
  columns: (MetricImportColumn | null)[],
): ParsedMetricRow[] {
  const rows: ParsedMetricRow[] = [];

  for (const line of grid) {
    const cells: Partial<Record<MetricImportColumn, string>> = {};
    let hasContent = false;

    columns.forEach((column, index) => {
      if (!column) {
        return;
      }

      const text = (line.cells[index] ?? '').trim();
      if (text !== '') {
        cells[column] = text;
        hasContent = true;
      }
    });

    // A trailing blank line, or a spacer between sections, is not a rejected
    // row. It is nothing at all.
    if (hasContent) {
      rows.push({ rowNumber: line.rowNumber, cells });
    }
  }

  return rows;
}

/** Read the first worksheet of an already-opened workbook into a grid of trimmed strings. */
function readWorkbook(workbook: Workbook): {
  sheetName: string;
  grid: { rowNumber: number; cells: string[] }[];
} {
  const sheet = workbook.worksheets[0];

  if (!sheet) {
    throw new BadRequestError('The workbook has no sheets');
  }

  const grid: { rowNumber: number; cells: string[] }[] = [];
  let width = 0;

  sheet.eachRow({ includeEmpty: false }, (row: Row, rowNumber: number) => {
    width = Math.max(width, row.cellCount);

    const cells: string[] = [];
    for (let index = 1; index <= width; index += 1) {
      cells.push(cellText(row.getCell(index).value));
    }

    grid.push({ rowNumber, cells });
  });

  return { sheetName: sheet.name, grid };
}

/** Read a CSV into a grid of trimmed strings. */
function readCsv(buffer: Buffer): { rowNumber: number; cells: string[] }[] {
  let records: string[][];

  try {
    records = parse(buffer, {
      bom: true,
      columns: false,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    }) as string[][];
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unreadable';
    throw new BadRequestError(`That file could not be read as CSV: ${detail}`);
  }

  // No sheet to number against, so the line number is the row number, which is
  // what a text editor shows the uploader anyway.
  return records.map((cells, index) => ({ rowNumber: index + 1, cells }));
}

/**
 * Is this a file this reader can take at all?
 *
 * Content sniffing would be better but an xlsx is a zip and a CSV is anything
 * at all, so the extension is the only honest signal.
 *
 * @throws BadRequestError When it is neither a spreadsheet nor a CSV.
 */
export function assertImportableExtension(filename: string): '.csv' | '.xlsx' {
  const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();

  if (extension === '.csv') {
    return '.csv';
  }

  if (extension === '.xlsx' || extension === '.xlsm') {
    return '.xlsx';
  }

  throw new BadRequestError(
    `Upload a .xlsx or .csv file, not ${extension || 'a file with no extension'}`,
  );
}

/**
 * What an xlsx may expand to once it is unzipped.
 *
 * `METRIC_IMPORT_MAX_BYTES` only limits the bytes that arrive. ExcelJS
 * inflates every part of the archive into memory, and XML compresses so well
 * that a 5MB upload can legitimately be ten times that opened, while a
 * crafted one can be thousands of times. Fifty megabytes is far beyond any
 * workbook this importer is for and still a sane amount of heap for one
 * request.
 */
const MAX_EXPANDED_BYTES = 50 * 1024 * 1024;

/** A zip's local file header, which is where every xlsx starts. */
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * The OLE compound file header. An old `.xls`, and also what Excel writes for
 * a password-protected `.xlsx`, which is why it gets a message of its own:
 * the second is a file somebody believes is a perfectly good workbook.
 */
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/**
 * Check the bytes are what the filename claims, before anything parses them.
 *
 * The extension is the only signal for which reader to use, but it is typed
 * by whoever named the file. Without this a PDF renamed `.xlsx` surfaces as
 * ExcelJS's own complaint, and a workbook saved under a `.csv` name is read as
 * a page of binary noise and rejected row by row with nothing pointing at the
 * real cause.
 *
 * For an xlsx this also adds up the sizes the archive declares for its
 * parts, which is the only way to refuse a zip bomb before it is inflated.
 * Those sizes are written by whoever made the file, so a hand-crafted archive
 * can understate them; on an admin-only route the check is there for the
 * honest file that is far bigger than it looks, not as a defence against an
 * admin.
 *
 * @param kind What `assertImportableExtension` made of the filename.
 * @throws BadRequestError When the file is empty, the bytes are not the kind
 *   the name says, or the workbook expands past `MAX_EXPANDED_BYTES`.
 */
export function assertImportableContent(kind: '.csv' | '.xlsx', buffer: Buffer): void {
  if (buffer.length === 0) {
    throw new BadRequestError('That file is empty');
  }

  const isZip = buffer.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC);

  if (kind === '.csv') {
    if (isZip) {
      throw new BadRequestError(
        'That file is an Excel workbook with a .csv name. Rename it to .xlsx and upload it again',
      );
    }

    // Text has no NUL bytes in it. A UTF-16 export would, but nothing else
    // here would read one either, so it is refused with the rest.
    if (buffer.subarray(0, 8192).includes(0)) {
      throw new BadRequestError('That file is named .csv but is not a text file');
    }

    return;
  }

  if (buffer.subarray(0, OLE_MAGIC.length).equals(OLE_MAGIC)) {
    throw new BadRequestError(
      'That file is an old .xls workbook or is password protected. Save it as an unprotected .xlsx and upload it again',
    );
  }

  if (!isZip) {
    throw new BadRequestError('That file is named .xlsx but is not an Excel workbook');
  }

  const expanded = declaredExpandedSize(buffer);

  if (expanded === null) {
    throw new BadRequestError('That file could not be opened as a spreadsheet');
  }

  if (expanded > MAX_EXPANDED_BYTES) {
    throw new BadRequestError(
      `That workbook expands to more than ${MAX_EXPANDED_BYTES / (1024 * 1024)}MB once opened`,
    );
  }
}

/**
 * Sum the uncompressed sizes a zip's central directory declares.
 *
 * Read by hand because the alternative is handing the archive to a zip
 * library, which is the step being guarded.
 *
 * @returns The total in bytes, or null when the archive is malformed or uses
 *   zip64 directory records, which nothing a few megabytes long needs.
 */
function declaredExpandedSize(buffer: Buffer): number | null {
  // The end of central directory record is 22 bytes plus a comment of up to
  // 65535, so it is somewhere in the last 65557 bytes, searched from the end.
  const floor = Math.max(0, buffer.length - 22 - 0xffff);
  let end = -1;

  for (let at = buffer.length - 22; at >= floor; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }

  if (end < 0) {
    return null;
  }

  const entries = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);

  if (entries === 0xffff || at === 0xffffffff) {
    return null;
  }

  let total = 0;

  for (let index = 0; index < entries; index += 1) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== 0x02014b50) {
      return null;
    }

    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    let size = buffer.readUInt32LE(at + 24);

    // A zip64 entry parks 0xffffffff here and the real size in its extra
    // field. Some writers do that for every entry regardless of size.
    if (size === 0xffffffff) {
      const real = zip64UncompressedSize(
        buffer.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength),
      );

      if (real === null) {
        return null;
      }

      size = real;
    }

    total += size;
    at += 46 + nameLength + extraLength + commentLength;
  }

  return total;
}

/**
 * The uncompressed size from a central directory entry's zip64 extra field.
 *
 * @returns Null when there is no such field. A size past what a number holds
 *   exactly is returned as Infinity, which is over any ceiling.
 */
function zip64UncompressedSize(extra: Buffer): number | null {
  let at = 0;

  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const length = extra.readUInt16LE(at + 2);

    if (id === 0x0001 && length >= 8 && at + 12 <= extra.length) {
      const size = extra.readBigUInt64LE(at + 4);

      return size > BigInt(Number.MAX_SAFE_INTEGER) ? Infinity : Number(size);
    }

    at += 4 + length;
  }

  return null;
}

/**
 * Read a flat sheet of metric readings into rows this importer understands.
 *
 * Nothing here knows what a metric is. It turns two file formats into one
 * shape and complains about the header, and every judgement about the values
 * themselves happens later, against the catalogue in the database.
 *
 * @param source The opened workbook, or the raw bytes of a CSV. The caller
 *   opens the workbook because it has to look inside to decide whether this
 *   reader or the SCI workbook reader should have it.
 * @returns The data rows, and any complaint about the header.
 * @throws BadRequestError When the file cannot be read, the header is missing
 *   `metric_code`, or there are no data rows.
 */
export function parseMetricFile(source: Buffer | Workbook): ParsedMetricFile {
  const { sheetName, grid } = Buffer.isBuffer(source)
    ? { sheetName: null, grid: readCsv(source) }
    : readWorkbook(source);

  const [header, ...body] = grid;

  if (!header) {
    throw new BadRequestError('That file is empty');
  }

  const { columns, issues } = mapHeader(header.cells, sheetName);
  const rows = toRows(body, columns);

  if (rows.length === 0) {
    throw new BadRequestError('That file has a header but no readings under it');
  }

  return { sheetName, rows, issues };
}
