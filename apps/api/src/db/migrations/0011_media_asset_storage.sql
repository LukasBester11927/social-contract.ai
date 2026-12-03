-- media_asset gains what an S3 object needs: the bucket it lives in, whether
-- it is served signed or unsigned, a checksum, and room for a real key.

ALTER TABLE "media_asset" ALTER COLUMN "storage_key" SET DATA TYPE varchar(1024);--> statement-breakpoint

-- Added nullable, backfilled, then made NOT NULL. A plain NOT NULL add fails
-- on a table with rows in it, and there is no sensible default: the bucket a
-- row belongs to is a fact about where its bytes went, not configuration.
--
-- Rows that predate this migration describe objects nobody ever wrote: the
-- seed made them so the publication constraint had a file to point at.
-- 'unconfigured' marks them as that, so a fetch fails on a bucket that does
-- not exist rather than quietly reaching into the one configured today.
ALTER TABLE "media_asset" ADD COLUMN "bucket" varchar(63);--> statement-breakpoint
UPDATE "media_asset" SET "bucket" = 'unconfigured' WHERE "bucket" IS NULL;--> statement-breakpoint
ALTER TABLE "media_asset" ALTER COLUMN "bucket" SET NOT NULL;--> statement-breakpoint

-- Defaults to private, which is the safe direction for a backfill: a file
-- that should have been public renders as a broken image, one that should
-- have been private would be readable by anyone who guessed the key.
ALTER TABLE "media_asset" ADD COLUMN "visibility" varchar(10) DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "checksum_sha256" char(64);--> statement-breakpoint
CREATE INDEX "idx_media_asset_created" ON "media_asset" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "chk_media_asset_visibility" CHECK ("media_asset"."visibility" IN ('public', 'private'));
