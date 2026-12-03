import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { datasetImport } from './dataset-import';

export const datasetImportError = pgTable(
  'dataset_import_error',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    datasetImportId: uuid('dataset_import_id')
      .notNull()
      .references(() => datasetImport.id, { onDelete: 'cascade' }),
    severity: varchar('severity', { length: 10 }).notNull().default('error'),
    sheetName: varchar('sheet_name', { length: 80 }),
    rowNumber: integer('row_number'),
    columnName: varchar('column_name', { length: 80 }),
    rawValue: text('raw_value'),
    errorCode: varchar('error_code', { length: 50 }).notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_import_error_import').on(table.datasetImportId, table.severity),
    check('chk_import_error_severity', sql`${table.severity} IN ('error', 'warning')`),
    check(
      'chk_import_error_row',
      sql`${table.rowNumber} IS NULL OR ${table.rowNumber} > 0`,
    ),
  ],
);

export type DatasetImportError = typeof datasetImportError.$inferSelect;
export type NewDatasetImportError = typeof datasetImportError.$inferInsert;
