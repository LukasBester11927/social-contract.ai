import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { scorecardModel } from './scorecard-model';

/**
 * sheet_map says where things live in the workbook (sheet name, header row,
 * column letters), so a layout change is a data change, not a code change.
 */
export const workbookTemplate = pgTable(
  'workbook_template',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 40 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    scorecardModelId: uuid('scorecard_model_id')
      .notNull()
      .references(() => scorecardModel.id, { onDelete: 'restrict' }),
    version: varchar('version', { length: 20 }).notNull().default('1.0'),
    sheetMap: jsonb('sheet_map').notNull().default({}),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_workbook_template_model').on(table.scorecardModelId)],
);

export type WorkbookTemplate = typeof workbookTemplate.$inferSelect;
export type NewWorkbookTemplate = typeof workbookTemplate.$inferInsert;
