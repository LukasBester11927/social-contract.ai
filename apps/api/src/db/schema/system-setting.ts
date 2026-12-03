import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users';

export const systemSetting = pgTable(
  'system_setting',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    key: varchar('key', { length: 80 }).notNull().unique(),
    value: text('value'),
    valueType: varchar('value_type', { length: 20 }).notNull().default('string'),
    description: text('description'),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_system_setting_value_type',
      sql`${table.valueType} IN ('string', 'integer', 'boolean', 'json')`,
    ),
  ],
);

export type SystemSetting = typeof systemSetting.$inferSelect;
export type NewSystemSetting = typeof systemSetting.$inferInsert;
