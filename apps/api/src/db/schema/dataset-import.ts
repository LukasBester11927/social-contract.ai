import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { dataset } from './dataset';
import { indexScope } from './index-scope';
import { mediaAsset } from './media-asset';
import { reportingPeriod } from './reporting-period';
import { users } from './users';
import { workbookTemplate } from './workbook-template';

export const datasetImport = pgTable(
  'dataset_import',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    datasetId: uuid('dataset_id')
      .notNull()
      .references(() => dataset.id, { onDelete: 'restrict' }),
    workbookTemplateId: uuid('workbook_template_id').references(
      () => workbookTemplate.id,
      {
        onDelete: 'set null',
      },
    ),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'restrict' }),
    indexScopeId: uuid('index_scope_id').references(() => indexScope.id, {
      onDelete: 'set null',
    }),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sourceAssetId: uuid('source_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    sourceFilename: varchar('source_filename', { length: 255 }),
    fileChecksum: varchar('file_checksum', { length: 64 }),
    rowCount: integer('row_count').notNull().default(0),
    acceptedRowCount: integer('accepted_row_count').notNull().default(0),
    rejectedRowCount: integer('rejected_row_count').notNull().default(0),
    warningCount: integer('warning_count').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    errorSummary: text('error_summary'),
    notes: text('notes'),
    /**
     * The applied import that replaced this one, by covering an overlapping
     * date range for the same scope. The rows this import wrote are still
     * there, stamped `superseded_at`, and this is how to find what replaced
     * them.
     */
    supersededByImportId: uuid('superseded_by_import_id').references(
      (): AnyPgColumn => datasetImport.id,
      { onDelete: 'set null' },
    ),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_dataset_import_period').on(table.datasetId, table.reportingPeriodId),
    index('idx_dataset_import_scope').on(table.indexScopeId),
    index('idx_dataset_import_status').on(table.status),
    index('idx_dataset_import_checksum')
      .on(table.fileChecksum)
      .where(sql`${table.fileChecksum} IS NOT NULL`),
    check(
      'chk_dataset_import_status',
      sql`${table.status} IN ('pending', 'validating', 'failed', 'applied', 'rolled_back')`,
    ),
    check(
      'chk_dataset_import_counts',
      sql`${table.rowCount} >= 0 AND ${table.acceptedRowCount} >= 0 AND ${table.rejectedRowCount} >= 0
          AND ${table.warningCount} >= 0
          AND ${table.acceptedRowCount} + ${table.rejectedRowCount} <= ${table.rowCount}`,
    ),
    check(
      'chk_dataset_import_completion',
      sql`${table.completedAt} IS NULL OR ${table.completedAt} >= ${table.startedAt}`,
    ),
  ],
);

export type DatasetImport = typeof datasetImport.$inferSelect;
export type NewDatasetImport = typeof datasetImport.$inferInsert;
