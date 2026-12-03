import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { mediaAsset } from './media-asset';
import { users } from './users';

export const contentPage = pgTable(
  'content_page',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 120 }).notNull().unique(),
    title: varchar('title', { length: 200 }).notNull(),
    pageType: varchar('page_type', { length: 20 }).notNull().default('content'),
    body: jsonb('body').notNull().default({}),
    metaTitle: varchar('meta_title', { length: 200 }),
    metaDescription: varchar('meta_description', { length: 320 }),
    ogImageAssetId: uuid('og_image_asset_id').references(() => mediaAsset.id, {
      onDelete: 'set null',
    }),
    showInNav: boolean('show_in_nav').notNull().default(false),
    navLabel: varchar('nav_label', { length: 60 }),
    navOrder: smallint('nav_order').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_content_page_nav')
      .on(table.navOrder)
      .where(sql`${table.showInNav}`),
    uniqueIndex('uq_content_page_single_home')
      .on(table.pageType)
      .where(sql`${table.pageType} = 'home'`),
    check(
      'chk_content_page_type',
      sql`${table.pageType} IN ('home', 'content', 'legal')`,
    ),
    check('chk_content_page_status', sql`${table.status} IN ('draft', 'published')`),
    check(
      'chk_content_page_published',
      sql`${table.status} <> 'published' OR ${table.publishedAt} IS NOT NULL`,
    ),
  ],
);

export type ContentPage = typeof contentPage.$inferSelect;
export type NewContentPage = typeof contentPage.$inferInsert;

// trg_content_page_updated_at has no Drizzle equivalent, see TRIGGERS.md.
