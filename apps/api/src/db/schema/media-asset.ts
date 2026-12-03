import { sql } from 'drizzle-orm';
import {
  char,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * Every file the system holds: covers, award banners, og images, the report
 * PDFs and the spreadsheets an import was read from.
 *
 * The row is the record, the bucket holds the bytes. Nothing is stored in
 * Postgres: a large object column would put report PDFs in the backups, in
 * the replication stream and in the memory of every process that reads the
 * row, and none of that is what a database is good at.
 */
export const mediaAsset = pgTable(
  'media_asset',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * The object's key in the bucket, prefix and all, so a row names exactly
     * one object and nothing has to reassemble a path to find it.
     *
     * 1024 because that is S3's own ceiling on a key. The old 255 was a
     * guess, and a key carries an environment prefix, a folder, a uuid and
     * the original filename.
     */
    storageKey: varchar('storage_key', { length: 1024 }).notNull().unique(),
    /**
     * Which bucket it is in, rather than whichever one `S3_BUCKET` happens to
     * name today. Stored so that a rename, a migration between buckets or a
     * restore into a second one leaves every existing row still resolvable.
     */
    bucket: varchar('bucket', { length: 63 }).notNull(),
    /**
     * `public` or `private`, and it decides how a URL is made rather than
     * describing an ACL.
     *
     * A public object sits under the `public/` prefix, which a bucket policy
     * (or CloudFront in front of it) serves unsigned, and its URL is durable:
     * an og:image is fetched by a crawler days after the page was shared, and
     * a cover behind a link that expires in fifteen minutes cannot be cached
     * by anything. A private object is only ever reached through a signed URL
     * the API mints per request, after it has checked the caller may have it.
     */
    visibility: varchar('visibility', { length: 10 }).notNull().default('private'),
    filename: varchar('filename', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    byteSize: integer('byte_size').notNull(),
    /**
     * SHA-256 of the bytes, hex. Written on upload so an object can be checked
     * against the row that claims to describe it, and so a re-upload of the
     * same file is recognisable without fetching it back.
     */
    checksumSha256: char('checksum_sha256', { length: 64 }),
    width: integer('width'),
    height: integer('height'),
    altText: varchar('alt_text', { length: 255 }),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_media_asset_size', sql`${table.byteSize} > 0`),
    check(
      'chk_media_asset_visibility',
      sql`${table.visibility} IN ('public', 'private')`,
    ),
    // Orphan sweeps go the other way round to every other query here: find
    // the objects written before a cut-off that nothing points at.
    index('idx_media_asset_created').on(table.createdAt),
  ],
);

export type MediaAsset = typeof mediaAsset.$inferSelect;
export type NewMediaAsset = typeof mediaAsset.$inferInsert;
