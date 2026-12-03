ALTER TABLE "user_invitation" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_invitation" ADD COLUMN "revoked_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "user_invitation" ADD COLUMN "last_sent_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Every invitation so far was sent once, when it was created. Without this
-- the default stamps them all with the time the migration ran.
UPDATE "user_invitation" SET "last_sent_at" = "created_at";--> statement-breakpoint
ALTER TABLE "user_invitation" ADD CONSTRAINT "user_invitation_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitation" ADD CONSTRAINT "chk_user_invitation_revoked_or_accepted" CHECK ("user_invitation"."revoked_at" is null or "user_invitation"."accepted_at" is null);