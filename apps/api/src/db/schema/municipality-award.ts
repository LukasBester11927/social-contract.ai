import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { awardCategory } from './award-category';
import { mediaAsset } from './media-asset';
import { municipality } from './municipality';
import { province } from './province';
import { reportingPeriod } from './reporting-period';

/**
 * A won award. Worked out from the published ranking at import time and
 * written down, so the Awards page is a straight read. It also means last
 * year's winners stay put when this year's scores land.
 */
export const municipalityAward = pgTable(
  'municipality_award',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    awardCategoryId: uuid('award_category_id')
      .notNull()
      .references(() => awardCategory.id, { onDelete: 'restrict' }),
    municipalityId: uuid('municipality_id')
      .notNull()
      .references(() => municipality.id, { onDelete: 'cascade' }),
    reportingPeriodId: uuid('reporting_period_id')
      .notNull()
      .references(() => reportingPeriod.id, { onDelete: 'cascade' }),
    /** Set for provincial categories, null for national ones. */
    provinceId: uuid('province_id').references(() => province.id, {
      onDelete: 'set null',
    }),
    placement: smallint('placement').notNull().default(1),
    citation: text('citation'),
    bannerAssetId: uuid('banner_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    isPublished: boolean('is_published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One winner per placement, per category, per period, per province.
    // Without this two rows can both claim first place in the Eastern Cape.
    // The coalesce is because a null province never equals another null, so a
    // plain unique index would not constrain national categories at all.
    uniqueIndex('uq_municipality_award_placement').on(
      table.awardCategoryId,
      table.reportingPeriodId,
      sql`coalesce(${table.provinceId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      table.placement,
    ),
    index('idx_municipality_award_municipality').on(
      table.municipalityId,
      table.reportingPeriodId,
    ),
    check('chk_municipality_award_placement', sql`${table.placement} > 0`),
  ],
);

export type MunicipalityAward = typeof municipalityAward.$inferSelect;
export type NewMunicipalityAward = typeof municipalityAward.$inferInsert;
