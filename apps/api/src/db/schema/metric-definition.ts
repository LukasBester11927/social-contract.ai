import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  numeric,
  pgTable,
  smallint,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { pillar } from './pillar';

/** The fixed catalogue of roughly 100 metrics, shared across both scorecard models. */
export const metricDefinition = pgTable(
  'metric_definition',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * 160 rather than 80 because the SCI workbook names the metrics and
     * nothing else does. A code derived from a pillar and a heading such as
     * "Audit Committee / Municipal Public Accounts Committee functionality"
     * runs to a hundred characters on its own, and truncating it is how two
     * different metrics come to share a key.
     */
    code: varchar('code', { length: 160 }).notNull().unique(),
    name: varchar('name', { length: 250 }).notNull(),
    shortName: varchar('short_name', { length: 80 }),
    description: text('description'),
    metricType: varchar('metric_type', { length: 20 }).notNull().default('sci_metric'),
    theme: varchar('theme', { length: 60 }),
    /**
     * The pillar this metric is scored under.
     *
     * `scorecard_model_metric` already carries a pillar, per model. This is
     * the catalogue's own answer, and it exists because the SCI workbook has
     * one sheet per pillar and no model to speak of: the reading and the
     * pillar arrive together, and the dashboard groups by it without having
     * to pick a model first. Nullable, because the two legacy workbooks
     * grouped by theme and left this unanswered.
     */
    pillarId: uuid('pillar_id').references(() => pillar.id, { onDelete: 'set null' }),
    unit: varchar('unit', { length: 30 }).notNull().default('score'),
    /**
     * The unit as the source workbook words it: `% total expenditure`,
     * `evidence tests met /10`, `x national municipal median`.
     *
     * `unit` is the handful of buckets the schema can reason about, and it is
     * what a formatter switches on. This is what the analyst wrote, and it is
     * the only thing that makes `0.92` on the violent crime row readable. One
     * cannot be derived from the other, so both are kept.
     */
    unitLabel: varchar('unit_label', { length: 120 }),
    direction: varchar('direction', { length: 20 })
      .notNull()
      .default('higher_is_better'),
    scaleMin: numeric('scale_min', { precision: 18, scale: 4 }).notNull().default('0'),
    scaleMax: numeric('scale_max', { precision: 18, scale: 4 }).notNull().default('10'),
    decimalPlaces: smallint('decimal_places').notNull().default(1),
    iconKey: varchar('icon_key', { length: 50 }),
    methodologyNote: text('methodology_note'),
    sourceReference: text('source_reference'),
    displayOrder: smallint('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    index('idx_metric_definition_type').on(table.metricType, table.displayOrder),
    index('idx_metric_definition_theme').on(table.theme),
    index('idx_metric_definition_pillar').on(table.pillarId, table.displayOrder),
    check(
      'chk_metric_definition_type',
      sql`${table.metricType} IN ('sci_metric', 'context_indicator')`,
    ),
    check(
      'chk_metric_definition_unit',
      sql`${table.unit} IN ('score', 'percent', 'rand', 'days', 'months', 'count', 'index', 'ratio', 'status')`,
    ),
    check(
      'chk_metric_definition_direction',
      sql`${table.direction} IN ('higher_is_better', 'lower_is_better')`,
    ),
    check('chk_metric_definition_scale', sql`${table.scaleMax} > ${table.scaleMin}`),
    check(
      'chk_metric_definition_decimals',
      sql`${table.decimalPlaces} BETWEEN 0 AND 6`,
    ),
    check(
      'chk_metric_definition_sci_scale',
      sql`${table.metricType} <> 'sci_metric' OR (${table.scaleMin} = 0 AND ${table.scaleMax} = 10)`,
    ),
  ],
);

export type MetricDefinition = typeof metricDefinition.$inferSelect;
export type NewMetricDefinition = typeof metricDefinition.$inferInsert;
