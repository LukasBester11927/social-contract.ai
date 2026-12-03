import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { indexScope } from './index-scope';
import { mediaAsset } from './media-asset';
import { reportingPeriod } from './reporting-period';

/**
 * The category codes the check constraint accepts, copied from
 * `PUBLICATION_CATEGORIES` in `@social-contracts/shared/api-types`.
 *
 * Copied, not imported: `drizzle-kit generate` loads this file directly and
 * cannot resolve a workspace path alias, so an import here fails the migration
 * with MODULE_NOT_FOUND rather than at build time. `publication.spec.ts` fails
 * if the copy drifts from the original, which is the part that matters.
 */
export const PUBLICATION_CATEGORY_CODES_SQL = [
  'audit_outcomes',
  'financial_management',
  'procurement',
  'supply_chain_management',
  'ict',
  'wasteful_spending',
  'social_stability',
  'public_scandals',
  'livability',
  'citizen_score',
] as const;

/**
 * The document kinds and lifecycle states, copied from `PUBLICATION_TYPES`
 * and `PUBLICATION_STATUSES` for the same reason the categories are: this
 * file is loaded directly by `drizzle-kit generate`, which cannot resolve a
 * workspace path alias. `publication.spec.ts` fails if either copy drifts.
 */
export const PUBLICATION_TYPE_CODES_SQL = [
  'report',
  'brief',
  'methodology',
  'dataset',
  'press',
] as const;

export const PUBLICATION_STATUSES_SQL = ['draft', 'published', 'archived'] as const;

/** A code list as a SQL `IN` operand. */
function quoted(codes: readonly string[]): string {
  return codes.map((code) => `'${code}'`).join(', ');
}

/** The report library. One row per downloadable document. */
export const publication = pgTable(
  'publication',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    title: varchar('title', { length: 250 }).notNull(),
    abstract: text('abstract'),
    publicationType: varchar('publication_type', { length: 40 }).notNull(),
    /**
     * The governance theme the library files it under, from
     * `PUBLICATION_CATEGORIES`. Nullable because a methodology note or a press
     * release is about the index itself and belongs under no theme.
     */
    category: varchar('category', { length: 60 }),
    publishedOn: date('published_on'),
    reportingPeriodId: uuid('reporting_period_id').references(
      () => reportingPeriod.id,
      { onDelete: 'set null' },
    ),
    /** Set when a document is about one municipality, province or the country. */
    indexScopeId: uuid('index_scope_id').references(() => indexScope.id, {
      onDelete: 'set null',
    }),
    coverAssetId: uuid('cover_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    fileAssetId: uuid('file_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    /** Paywalled. Access comes from an `entitlement` row. */
    requiresPurchase: boolean('requires_purchase').notNull().default(false),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    downloadCount: integer('download_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_publication_listing').on(
      table.status,
      table.publishedOn.desc().nullsLast(),
    ),
    index('idx_publication_type').on(table.publicationType),
    index('idx_publication_scope').on(table.indexScopeId),
    // Every list request the category rail makes filters on this alongside
    // status, and the ordering column is already in the listing index.
    index('idx_publication_category').on(table.category),
    check(
      'chk_publication_type',
      sql`${table.publicationType} IN (${sql.raw(quoted(PUBLICATION_TYPE_CODES_SQL))})`,
    ),
    check(
      'chk_publication_category',
      // `sql.raw`, because interpolating a value into a Drizzle template emits
      // a bind parameter, and a `$1` in DDL is not a string literal. The codes
      // are our own identifiers, matched by the test, so there is nothing here
      // a caller could influence.
      sql`${table.category} IS NULL OR ${table.category} IN (${sql.raw(
        quoted(PUBLICATION_CATEGORY_CODES_SQL),
      )})`,
    ),
    check(
      'chk_publication_status',
      sql`${table.status} IN (${sql.raw(quoted(PUBLICATION_STATUSES_SQL))})`,
    ),
    // A published document must be dated and downloadable. Without the file
    // the library renders a card whose only button does nothing.
    check(
      'chk_publication_published',
      sql`${table.status} <> 'published' OR (${table.publishedOn} IS NOT NULL AND ${table.fileAssetId} IS NOT NULL)`,
    ),
    check('chk_publication_downloads', sql`${table.downloadCount} >= 0`),
  ],
);

export type Publication = typeof publication.$inferSelect;
export type NewPublication = typeof publication.$inferInsert;

// trg_publication_updated_at has no Drizzle equivalent, see TRIGGERS.md.
