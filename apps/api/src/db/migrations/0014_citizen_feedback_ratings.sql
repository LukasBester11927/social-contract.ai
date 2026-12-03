-- Hand-edited after generation: drizzle-kit emitted the two new columns as a
-- bare ADD COLUMN ... NOT NULL, which fails on the first row written under
-- 0013. The subject is folded into the message before it is dropped so that
-- nothing somebody wrote is lost, and rows from before the form asked for a
-- neighbourhood and occupation get an empty string for each.
UPDATE "citizen_feedback" SET "message" = "subject" || E'\n\n' || "message";--> statement-breakpoint
ALTER TABLE "citizen_feedback" ALTER COLUMN "message" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "citizen_feedback" DROP COLUMN "subject";--> statement-breakpoint
ALTER TABLE "citizen_feedback" ADD COLUMN "neighbourhood" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "citizen_feedback" ALTER COLUMN "neighbourhood" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "citizen_feedback" ADD COLUMN "occupation" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "citizen_feedback" ALTER COLUMN "occupation" DROP DEFAULT;--> statement-breakpoint
CREATE TABLE "citizen_feedback_rating" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citizen_feedback_id" uuid NOT NULL,
	"question_key" varchar(50) NOT NULL,
	"rating" smallint NOT NULL,
	CONSTRAINT "chk_citizen_feedback_rating_scale" CHECK ("citizen_feedback_rating"."rating" BETWEEN 1 AND 10)
);
--> statement-breakpoint
ALTER TABLE "citizen_feedback_rating" ADD CONSTRAINT "citizen_feedback_rating_citizen_feedback_id_citizen_feedback_id_fk" FOREIGN KEY ("citizen_feedback_id") REFERENCES "public"."citizen_feedback"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_citizen_feedback_rating_once" ON "citizen_feedback_rating" USING btree ("citizen_feedback_id","question_key");
