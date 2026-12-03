-- Email becomes the sole login identifier; `users.username` goes away.
--
-- Drop the index before the column. Postgres would drop a dependent index
-- along with the column anyway, but naming it here keeps the intent readable
-- in the migration history rather than leaving it an implicit side effect.
--
-- No backfill is needed: `users.email` is already NOT NULL and already carries
-- the unique index `users_email_key` on `lower(email)`, so every row can
-- already be addressed by the identifier that replaces the one being removed.
-- This is destructive and one-way. Any account whose username was the only
-- thing anyone knew it by is now reached by its email address instead.
DROP INDEX "users_username_key";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "username";
