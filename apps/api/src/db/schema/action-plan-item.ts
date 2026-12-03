import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { actionPlan } from './action-plan';

/** One numbered step in an action plan. */
export const actionPlanItem = pgTable(
  'action_plan_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actionPlanId: uuid('action_plan_id')
      .notNull()
      .references(() => actionPlan.id, { onDelete: 'cascade' }),
    sequenceNumber: smallint('sequence_number').notNull(),
    heading: varchar('heading', { length: 120 }).notNull(),
    body: text('body').notNull(),
    /**
     * Which of the workbook's themes this step sits under.
     *
     * Free text rather than a CHECK or a foreign key. The local workbook
     * groups its fifty metrics under thirteen themes that do not line up with
     * its six pillars, and question 12 has not settled which taxonomy is
     * real. Constraining it now would bake in whichever one we guessed.
     */
    theme: varchar('theme', { length: 20 }).notNull(),
  },
  (table) => [
    uniqueIndex('uq_action_plan_item_sequence').on(
      table.actionPlanId,
      table.sequenceNumber,
    ),
    check('chk_action_plan_item_sequence', sql`${table.sequenceNumber} > 0`),
  ],
);

export type ActionPlanItem = typeof actionPlanItem.$inferSelect;
export type NewActionPlanItem = typeof actionPlanItem.$inferInsert;
