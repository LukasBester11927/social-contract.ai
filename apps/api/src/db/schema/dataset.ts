import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const dataset = pgTable(
  'dataset',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 150 }).notNull().unique(),
    description: text('description'),
    sourceType: varchar('source_type', { length: 20 }).notNull(),
    sourceUri: text('source_uri'),
    schemaVersion: varchar('schema_version', { length: 20 }).notNull().default('1.0'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // contractual ceiling: exactly one active dataset in Phase 1
    uniqueIndex('uq_dataset_single_active')
      .on(table.isActive)
      .where(sql`${table.isActive}`),
    check(
      'chk_dataset_source_type',
      sql`${table.sourceType} IN ('csv', 'google_sheet', 'workbook')`,
    ),
  ],
);

export type Dataset = typeof dataset.$inferSelect;
export type NewDataset = typeof dataset.$inferInsert;
