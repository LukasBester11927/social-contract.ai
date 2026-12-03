-- Collapse `user_role` from three values to two: 'consumer' and 'analyst'
-- both become 'user', leaving 'admin' as the only privileged role.
--
-- Hand-written rather than left as drizzle-kit emitted it. The generated
-- version dropped the type and cast the column straight back, which fails on
-- the first existing row: 'consumer' is not a member of the new enum, so the
-- cast aborts the whole migration. The columns go to text first, the values
-- are mapped while they are text, and only then does the new enum go on.
--
-- Analysts lose the publications and enquiries routes by design. Those sit
-- behind `requireRole('analyst')` today and behind `requireRole('admin')`
-- from here, and nothing grants the capability back automatically: an admin
-- re-grants the role to whoever still needs it. Do not "fix" this by mapping
-- 'analyst' to 'admin', which would hand every analyst user management,
-- invitations and publication delete as a side effect of a rename.

ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "user_invitation" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint

ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "user_invitation" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint

UPDATE "users" SET "role" = 'user' WHERE "role" IN ('consumer', 'analyst');--> statement-breakpoint
UPDATE "user_invitation" SET "role" = 'user' WHERE "role" IN ('consumer', 'analyst');--> statement-breakpoint

DROP TYPE "public"."user_role";--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint

ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";--> statement-breakpoint
ALTER TABLE "user_invitation" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";--> statement-breakpoint

ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'user'::"public"."user_role";--> statement-breakpoint
ALTER TABLE "user_invitation" ALTER COLUMN "role" SET DEFAULT 'user'::"public"."user_role";
