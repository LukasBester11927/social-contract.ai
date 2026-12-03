import { createHash } from 'node:crypto';
import type {
  MetricImportIssue,
  MetricImportResponse,
  MetricImportScores,
  MetricImportStatus,
} from '@social-contracts/shared/api-types';
import { eq, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import {
  dataset,
  datasetImport,
  datasetImportError,
  metricDefinition,
  metricValue,
} from '../db/schema';
import { logger } from '../config/logger';
import { ServiceUnavailableError } from '../errors/http-error';
import { storeAsset } from '../media/media.service';
import { mediaContentType } from '../middleware/upload';
import {
  resolveMunicipalityPeriod,
  type MunicipalityPeriodTarget,
  type PeriodRange,
} from '../municipalities/resolve-target';
import {
  assertImportableContent,
  assertImportableExtension,
  parseMetricFile,
  type ParsedMetricFile,
} from './metric-import.parser';
import { validateMetricRows, type CatalogueEntry } from './metric-import.validate';
import {
  countMetricRows,
  isSciWorkbook,
  openWorkbook,
  parseSciWorkbook,
  type ParsedSciWorkbook,
} from './sci-workbook.parser';
import { validateSciWorkbook } from './sci-workbook.validate';
import { applySciWorkbook, loadPillars } from './sci-workbook.writer';
import { supersedeOverlapping, type SupersededPeriod } from './supersede';

/**
 * How many issues come back in the response.
 *
 * Every issue is written to `dataset_import_error` whatever this is set to,
 * so nothing is lost. This only stops a file where every row is wrong from
 * answering with a megabyte of near-identical complaints.
 */
const MAX_REPORTED_ISSUES = 100;

/** The dataset rows are written under when no other active dataset exists. */
const FALLBACK_DATASET_NAME = 'Manual metric uploads';

export interface MetricImportRequest {
  /** Demarcation code, already upper-cased by the schema. */
  code: string;
  /** The inclusive dates the file covers, already validated. */
  period: PeriodRange;
  file: { buffer: Buffer; originalname: string };
  /** The admin who uploaded it, recorded on the import row. */
  userId: string;
  /**
   * A backup `archiveUpload` has already made of this file. Set by a caller
   * that has to know the file is safe before it writes anything of its own;
   * left out, the import makes the backup itself.
   */
  sourceAssetId?: string;
}

/**
 * The dataset every manual upload is recorded against.
 *
 * `uq_dataset_single_active` allows exactly one active dataset, which is the
 * Phase 1 contractual ceiling, so this takes whichever one is active rather
 * than making a second. Only when there is none at all, which is the state of
 * a database that has only ever been seeded, does it create one.
 *
 * @param sourceType `workbook` or `csv`, matching what was uploaded.
 * @returns The active dataset's id.
 */
async function resolveDataset(sourceType: 'workbook' | 'csv'): Promise<string> {
  const [active] = await db
    .select({ id: dataset.id })
    .from(dataset)
    .where(eq(dataset.isActive, true))
    .limit(1);

  if (active) {
    return active.id;
  }

  try {
    const [created] = await db
      .insert(dataset)
      .values({
        name: FALLBACK_DATASET_NAME,
        description:
          'Created for the first spreadsheet uploaded through the admin API.',
        sourceType,
      })
      .returning({ id: dataset.id });

    return created.id;
  } catch (error) {
    // Two first uploads at once. The other one won, and its dataset is the
    // active one, so read it back rather than failing an upload over a race
    // that has already resolved itself.
    if (isUniqueViolation(error)) {
      const [winner] = await db
        .select({ id: dataset.id })
        .from(dataset)
        .where(eq(dataset.isActive, true))
        .limit(1);

      if (winner) {
        return winner.id;
      }
    }

    throw error;
  }
}

/** The metric catalogue, keyed by the code an uploader would type. */
async function loadCatalogue(): Promise<Map<string, CatalogueEntry>> {
  const rows = await db
    .select({
      code: metricDefinition.code,
      id: metricDefinition.id,
      isActive: metricDefinition.isActive,
    })
    .from(metricDefinition);

  return new Map(
    rows.map((row) => [row.code.toLowerCase(), { id: row.id, isActive: row.isActive }]),
  );
}

/** Issues, errors before warnings, then in the order they were found. */
function orderIssues(issues: MetricImportIssue[]): MetricImportIssue[] {
  return [
    ...issues.filter((issue) => issue.severity === 'error'),
    ...issues.filter((issue) => issue.severity === 'warning'),
  ];
}

/**
 * Back the uploaded spreadsheet up to the bucket, privately, and hand back
 * the asset id for the import row.
 *
 * `dataset_import` records the filename and a checksum, which say what was
 * uploaded but never let anybody open it. An import that wrote the wrong
 * readings is answered by the file itself, and so is a database restored to
 * a point before the import, so the file is kept for every attempt, rejected
 * ones included.
 *
 * Required, not best effort. It used to log a warning and carry on, which
 * meant an unreachable bucket produced imports with nothing behind them and
 * nobody noticed until the file was wanted. It runs before anything is
 * written, so failing here leaves no trace but the object, if one landed.
 *
 * Always `private`, which files it under `private/imports/`: only a URL the
 * API signs reaches it, and the bucket policy and the task role's delete
 * deny are both written against that prefix.
 *
 * @returns The `media_asset` id of the backup.
 * @throws ServiceUnavailableError When the bucket refused the file or the
 *   row naming it could not be written.
 */
export async function archiveUpload(
  file: MetricImportRequest['file'],
  userId: string,
): Promise<string> {
  try {
    const asset = await storeAsset({
      buffer: file.buffer,
      filename: file.originalname,
      mimeType: mediaContentType(file.originalname),
      visibility: 'private',
      folder: 'imports',
      uploadedByUserId: userId,
    });

    return asset.id;
  } catch (error) {
    logger.error(
      { err: error, filename: file.originalname },
      'Import refused: the source file could not be backed up',
    );

    throw new ServiceUnavailableError(
      'The file could not be backed up, so nothing was imported. Please try again.',
    );
  }
}

/**
 * Read the uploaded file and work out which of the two shapes it is.
 *
 * The decision is made from the contents, not from the filename or a field on
 * the request. An admin uploading a workbook should not have to declare which
 * kind it is, and being wrong would mean the file was read as the other shape
 * and rejected row by row with nothing in the message pointing at the cause.
 *
 * @returns The format, plus whichever reader's output goes with it.
 * @throws BadRequestError When the file is neither, or cannot be opened at all.
 */
async function readUpload(
  file: MetricImportRequest['file'],
): Promise<
  | { format: 'flat'; parsed: ParsedMetricFile; rowCount: number }
  | { format: 'sci_workbook'; parsed: ParsedSciWorkbook; rowCount: number }
> {
  const kind = assertImportableExtension(file.originalname);
  assertImportableContent(kind, file.buffer);

  // A CSV cannot be an SCI workbook: that format is several sheets, and a CSV
  // is one by definition.
  if (kind === '.csv') {
    const parsed = parseMetricFile(file.buffer);

    return { format: 'flat', parsed, rowCount: parsed.rows.length };
  }

  const workbook = await openWorkbook(file.buffer);

  if (isSciWorkbook(workbook)) {
    const parsed = parseSciWorkbook(workbook);

    return { format: 'sci_workbook', parsed, rowCount: countMetricRows(parsed) };
  }

  const parsed = parseMetricFile(workbook);

  return { format: 'flat', parsed, rowCount: parsed.rows.length };
}

/**
 * Prove an upload is one of the two shapes before a caller writes anything.
 *
 * `readUpload` is the only thing that decides what a file is, so this is a
 * call to it and nothing else: a second opinion here is how the pre-flight
 * comes to accept a file the import then refuses.
 *
 * For `POST /admin/municipalities`, which creates the register entry and then
 * applies the spreadsheet to it. The import cannot run first, because it
 * needs the `index_scope` that creating writes, and an unreadable file
 * reaching the importer afterwards would leave a municipality behind and
 * still answer with an error. The file is therefore opened twice, which is a
 * second pass over at most `MAX_UPLOAD_BYTES`.
 *
 * Only the shape is judged, not the readings: a workbook whose rows are wrong
 * passes here and comes back from the import as `rejected`, with the
 * municipality created and the complaints to act on.
 *
 * @throws BadRequestError When the file is neither shape, or cannot be opened
 *   at all.
 */
export async function assertReadableImport(
  file: MetricImportRequest['file'],
): Promise<void> {
  await readUpload(file);
}

/** The `dataset_import` row, written whichever way the file went. */
async function recordImport(
  tx: Tx,
  args: {
    datasetId: string;
    target: Awaited<ReturnType<typeof resolveMunicipalityPeriod>>;
    request: MetricImportRequest;
    sourceAssetId: string;
    checksum: string;
    rowCount: number;
    acceptedRowCount: number;
    warningCount: number;
    errorCount: number;
    status: MetricImportStatus;
  },
): Promise<string> {
  const [record] = await tx
    .insert(datasetImport)
    .values({
      datasetId: args.datasetId,
      reportingPeriodId: args.target.period.id,
      indexScopeId: args.target.scopeId,
      uploadedByUserId: args.request.userId,
      sourceAssetId: args.sourceAssetId,
      sourceFilename: args.request.file.originalname.slice(0, 255),
      fileChecksum: args.checksum,
      rowCount: args.rowCount,
      acceptedRowCount: args.acceptedRowCount,
      rejectedRowCount: args.rowCount - args.acceptedRowCount,
      warningCount: args.warningCount,
      status: args.status === 'applied' ? 'applied' : 'failed',
      errorSummary:
        args.errorCount === 0
          ? null
          : `${args.errorCount} problem${args.errorCount === 1 ? '' : 's'} found, nothing was written`,
      // The database's clock, not this process's. `started_at` defaults to
      // `now()`, which is microseconds and is the transaction's timestamp; a
      // JavaScript `Date` is milliseconds and is whenever the row was built.
      // Rounded down, it lands a fraction before `started_at` and
      // `chk_dataset_import_completion` refuses the whole import. Both sides
      // off one clock cannot disagree.
      completedAt: sql`now()`,
    })
    .returning({ id: datasetImport.id });

  return record.id;
}

/** Every complaint, on `dataset_import_error`, whatever the response reports. */
async function recordIssues(
  tx: Tx,
  importId: string,
  issues: MetricImportIssue[],
): Promise<void> {
  if (issues.length === 0) {
    return;
  }

  await tx.insert(datasetImportError).values(
    issues.map((issue) => ({
      datasetImportId: importId,
      severity: issue.severity,
      sheetName: issue.sheetName?.slice(0, 80) ?? null,
      rowNumber: issue.rowNumber,
      columnName: issue.columnName?.slice(0, 80) ?? null,
      rawValue: issue.rawValue,
      errorCode: issue.errorCode,
      message: issue.message,
    })),
  );
}

/**
 * What a read file turns into, whichever reader produced it.
 *
 * The two formats write completely different things: one writes readings, the
 * other writes readings, a catalogue, eight pillar scores and a headline. They
 * are reduced to this so that recording the import, storing the complaints,
 * deciding accepted from rejected and shaping the response happen once rather
 * than in two drifting copies.
 */
interface PreparedImport {
  issues: MetricImportIssue[];
  /**
   * Called only when nothing errored, inside the transaction that already
   * holds the `dataset_import` row.
   */
  apply: (
    tx: Tx,
    target: MunicipalityPeriodTarget,
    importId: string,
  ) => Promise<{
    acceptedRowCount: number;
    scores: MetricImportScores | null;
    superseded: SupersededPeriod[];
  }>;
}

/** Check a flat file against the catalogue and stage its readings. */
async function prepareFlatFile(parsed: ParsedMetricFile): Promise<PreparedImport> {
  const catalogue = await loadCatalogue();
  const { values, issues } = validateMetricRows(
    parsed.rows,
    catalogue,
    parsed.sheetName,
  );

  return {
    issues: [...parsed.issues, ...issues],
    apply: async (tx, target, importId) => {
      if (values.length === 0) {
        return { acceptedRowCount: 0, scores: null, superseded: [] };
      }

      // An upload replaces what was on file for its dates rather than merging
      // into it, so a metric left out of the corrected sheet is no longer
      // claimed. The replaced readings are kept, see `supersedeOverlapping`.
      const superseded = await supersedeOverlapping(tx, target, importId, 'readings');

      await tx.insert(metricValue).values(
        values.map((value) => ({
          indexScopeId: target.scopeId,
          metricDefinitionId: value.metricDefinitionId,
          reportingPeriodId: target.period.id,
          score: value.score,
          rawValue: value.rawValue,
          evidenceText: value.evidenceText,
          interpretation: value.interpretation,
          sourceReference: value.sourceReference,
          dataStatus: value.dataStatus,
          basis: value.basis,
          sourceImportId: importId,
        })),
      );

      return { acceptedRowCount: values.length, scores: null, superseded };
    },
  };
}

/** Check an SCI workbook against the pillar register and stage everything it states. */
async function prepareWorkbook(parsed: ParsedSciWorkbook): Promise<PreparedImport> {
  const pillars = await loadPillars();
  const validated = validateSciWorkbook(parsed, pillars);

  return {
    issues: validated.issues,
    apply: (tx, target, importId) =>
      applySciWorkbook(tx, validated, target, importId, pillars),
  };
}

/**
 * Apply a spreadsheet of metric readings to one municipality and period.
 *
 * Two shapes go through here. A `flat` file is a sheet of `metric_code,value`
 * rows and writes readings only. An `sci_workbook` is the municipal
 * intelligence dashboard: one sheet per pillar, so it writes the catalogue,
 * the readings, the pillar breakdown and the headline score together. Which
 * one it is comes from the file, see {@link readUpload}.
 *
 * All or nothing, both ways. One bad row stops the file, because the
 * alternative is a municipality carrying half a year of readings with nothing
 * on screen to say which half, and an analyst who has to diff two
 * spreadsheets to find out. On a workbook the stakes are higher still: a
 * pillar score written from metrics that were only half accepted is a
 * published number with nothing behind it. The rejected attempt is still
 * recorded, with a row on `dataset_import_error` per complaint, so
 * `dataset_import` is a complete history of what was tried.
 *
 * Writes happen inside one transaction which never throws: a throw would roll
 * back the import row and its errors as well, losing exactly the record the
 * uploader needs. The outcome comes back as a value instead, the same shape
 * refresh rotation uses in `auth/tokens.service.ts`.
 *
 * @returns The report, whichever way it went. A rejected file is a 200 with
 *   `status: 'rejected'`, not an error: the request did what was asked and the
 *   verdict is the payload.
 * An applied file replaces what the municipality had on file for any period
 * overlapping its dates, see `supersedeOverlapping`. A rejected one replaces
 * nothing.
 *
 * @throws NotFoundError When the municipality or its scope is missing. A
 *   period is created for dates the register has not seen, never refused.
 * @throws BadRequestError From the readers, when the file cannot be read as a
 *   sheet of metric readings at all.
 * @throws ServiceUnavailableError When the file could not be backed up, see
 *   {@link archiveUpload}. Nothing is written.
 */
export async function importMetricValues(
  request: MetricImportRequest,
): Promise<MetricImportResponse> {
  const upload = await readUpload(request.file);

  const target = await resolveMunicipalityPeriod(request.code, request.period);
  const isCsv = request.file.originalname.toLowerCase().endsWith('.csv');
  const datasetId = await resolveDataset(isCsv ? 'csv' : 'workbook');

  const checksum = createHash('sha256').update(request.file.buffer).digest('hex');
  const sourceAssetId =
    request.sourceAssetId ?? (await archiveUpload(request.file, request.userId));

  const outcome =
    upload.format === 'sci_workbook'
      ? await prepareWorkbook(upload.parsed)
      : await prepareFlatFile(upload.parsed);

  const issues = orderIssues(outcome.issues);
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.length - errorCount;
  const status: MetricImportStatus = errorCount === 0 ? 'applied' : 'rejected';

  const written = await db.transaction(async (tx) => {
    const importId = await recordImport(tx, {
      datasetId,
      target,
      request,
      sourceAssetId,
      checksum,
      rowCount: upload.rowCount,
      // The count is not known until the write has happened, and the row has
      // to exist first for the readings to point at it. Corrected below.
      acceptedRowCount: 0,
      warningCount,
      errorCount,
      status,
    });

    await recordIssues(tx, importId, issues);

    if (status !== 'applied') {
      return { importId, acceptedRowCount: 0, scores: null, superseded: [] };
    }

    const applied = await outcome.apply(tx, target, importId);

    await tx
      .update(datasetImport)
      .set({
        acceptedRowCount: applied.acceptedRowCount,
        rejectedRowCount: upload.rowCount - applied.acceptedRowCount,
      })
      .where(eq(datasetImport.id, importId));

    return { importId, ...applied };
  });

  return {
    importId: written.importId,
    status,
    format: upload.format,
    municipality: { code: target.code, name: target.name },
    period: target.period,
    sourceFilename: request.file.originalname,
    rowCount: upload.rowCount,
    acceptedRowCount: written.acceptedRowCount,
    rejectedRowCount: upload.rowCount - written.acceptedRowCount,
    warningCount,
    issues: issues.slice(0, MAX_REPORTED_ISSUES),
    truncated: issues.length > MAX_REPORTED_ISSUES,
    scores: written.scores,
    supersededPeriods: written.superseded,
  };
}
