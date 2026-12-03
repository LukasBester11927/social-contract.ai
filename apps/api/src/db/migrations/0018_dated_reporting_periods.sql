ALTER TABLE "reporting_period" DROP CONSTRAINT "chk_reporting_period_type";--> statement-breakpoint
DROP INDEX "uq_reporting_period_shape";--> statement-breakpoint
DROP INDEX "uq_metric_value_grain";--> statement-breakpoint
DROP INDEX "uq_pillar_score_grain";--> statement-breakpoint
DROP INDEX "uq_sci_score_grain";--> statement-breakpoint
ALTER TABLE "reporting_period" ALTER COLUMN "label" SET DATA TYPE varchar(40);--> statement-breakpoint
ALTER TABLE "dataset_import" ADD COLUMN "superseded_by_import_id" uuid;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sci_score" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_superseded_by_import_id_dataset_import_id_fk" FOREIGN KEY ("superseded_by_import_id") REFERENCES "public"."dataset_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_reporting_period_range" ON "reporting_period" USING btree ("period_start","period_end");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_reporting_period_shape" ON "reporting_period" USING btree ("period_type","calendar_year",coalesce("month_number", 0)) WHERE "reporting_period"."period_type" <> 'custom';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_metric_value_grain" ON "metric_value" USING btree ("index_scope_id","metric_definition_id","reporting_period_id") WHERE "metric_value"."superseded_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pillar_score_grain" ON "sci_pillar_score" USING btree ("index_scope_id","reporting_period_id","pillar_id") WHERE "sci_pillar_score"."superseded_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sci_score_grain" ON "sci_score" USING btree ("index_scope_id","reporting_period_id") WHERE "sci_score"."superseded_at" IS NULL;--> statement-breakpoint
ALTER TABLE "reporting_period" ADD CONSTRAINT "chk_reporting_period_type" CHECK ("reporting_period"."period_type" IN ('financial_year', 'annual', 'monthly', 'custom'));