import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { mediaAsset } from './media-asset';
import { municipalityType } from './municipality-type';
import { province } from './province';

export const municipality = pgTable(
  'municipality',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    demarcationCode: varchar('demarcation_code', { length: 10 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    slug: varchar('slug', { length: 150 }).notNull().unique(),
    provinceId: uuid('province_id')
      .notNull()
      .references(() => province.id, { onDelete: 'restrict' }),
    municipalityTypeId: uuid('municipality_type_id')
      .notNull()
      .references(() => municipalityType.id, { onDelete: 'restrict' }),
    /** The district this local municipality falls under. Null for metros and districts themselves. */
    districtMunicipalityId: uuid('district_municipality_id').references(
      (): AnyPgColumn => municipality.id,
      { onDelete: 'set null' },
    ),
    logoAssetId: uuid('logo_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    seatTown: varchar('seat_town', { length: 150 }),
    websiteUrl: varchar('website_url', { length: 255 }),
    mapUrl: varchar('map_url', { length: 500 }),
    latitude: numeric('latitude', { precision: 9, scale: 6 }),
    longitude: numeric('longitude', { precision: 9, scale: 6 }),
    population: integer('population'),
    householdCount: integer('household_count'),
    /**
     * Gross domestic product in rand, not in the "R 42.0 billion" the source
     * workbook writes. Stored as the quantity so two municipalities can be
     * compared and one formatter decides how it reads.
     */
    gdpRand: numeric('gdp_rand', { precision: 20, scale: 2 }),
    /** The sectors the local economy runs on, comma separated, as the analyst listed them. */
    coreEconomicSectors: text('core_economic_sectors'),
    summary: text('summary'),
    isPublished: boolean('is_published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_municipality_province').on(table.provinceId),
    index('idx_municipality_type').on(table.municipalityTypeId),
    index('idx_municipality_district').on(table.districtMunicipalityId),
    index('idx_municipality_published')
      .on(table.isPublished)
      .where(sql`${table.isPublished}`),
    // requires pg_trgm; verify the operator-class syntax against your drizzle-orm
    // version, this API has moved between releases
    index('idx_municipality_name_trgm').using('gin', sql`${table.name} gin_trgm_ops`),
    check(
      'chk_municipality_not_own_district',
      sql`${table.districtMunicipalityId} IS NULL OR ${table.districtMunicipalityId} <> ${table.id}`,
    ),
    check(
      'chk_municipality_latitude',
      sql`${table.latitude} IS NULL OR ${table.latitude} BETWEEN -90 AND 90`,
    ),
    check(
      'chk_municipality_longitude',
      sql`${table.longitude} IS NULL OR ${table.longitude} BETWEEN -180 AND 180`,
    ),
    check(
      'chk_municipality_population',
      sql`${table.population} IS NULL OR ${table.population} >= 0`,
    ),
    check(
      'chk_municipality_gdp',
      sql`${table.gdpRand} IS NULL OR ${table.gdpRand} >= 0`,
    ),
  ],
);

export type Municipality = typeof municipality.$inferSelect;
export type NewMunicipality = typeof municipality.$inferInsert;

// trg_municipality_updated_at (BEFORE UPDATE, calls set_updated_at()) has no
// Drizzle schema equivalent; it lives in the custom trigger migration, see
// TRIGGERS.md.
