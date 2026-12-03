ALTER TABLE "metric_value" DROP CONSTRAINT "chk_metric_value_reported_has_value";--> statement-breakpoint
ALTER TABLE "metric_definition" ALTER COLUMN "code" SET DATA TYPE varchar(160);--> statement-breakpoint
ALTER TABLE "municipality" ADD COLUMN "gdp_rand" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "municipality" ADD COLUMN "core_economic_sectors" text;--> statement-breakpoint
ALTER TABLE "metric_definition" ADD COLUMN "pillar_id" uuid;--> statement-breakpoint
ALTER TABLE "metric_definition" ADD COLUMN "unit_label" varchar(120);--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "scoring_rule" jsonb;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "raw_value_text" text;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "assessment" varchar(40);--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "weight_within_pillar" numeric(9, 8);--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "effective_weight" numeric(9, 8);--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "score_note" text;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "evidence_reference" text;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "methodology_version" text;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "weight_rationale" text;--> statement-breakpoint
ALTER TABLE "metric_value" ADD COLUMN "is_cogta_priority" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD COLUMN "data_completeness" numeric(5, 4);--> statement-breakpoint
ALTER TABLE "metric_definition" ADD CONSTRAINT "metric_definition_pillar_id_pillar_id_fk" FOREIGN KEY ("pillar_id") REFERENCES "public"."pillar"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_metric_definition_pillar" ON "metric_definition" USING btree ("pillar_id","display_order");--> statement-breakpoint
ALTER TABLE "municipality" ADD CONSTRAINT "chk_municipality_gdp" CHECK ("municipality"."gdp_rand" IS NULL OR "municipality"."gdp_rand" >= 0);--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "chk_metric_value_one_raw_value" CHECK ("metric_value"."raw_value" IS NULL OR "metric_value"."raw_value_text" IS NULL);--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "chk_metric_value_weights" CHECK (("metric_value"."weight_within_pillar" IS NULL OR ("metric_value"."weight_within_pillar" >= 0 AND "metric_value"."weight_within_pillar" <= 1))
      AND ("metric_value"."effective_weight"    IS NULL OR ("metric_value"."effective_weight"    >= 0 AND "metric_value"."effective_weight"    <= 1)));--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "chk_metric_value_reported_has_value" CHECK ("metric_value"."data_status" <> 'reported'
          OR "metric_value"."score" IS NOT NULL OR "metric_value"."raw_value" IS NOT NULL
          OR "metric_value"."raw_value_text" IS NOT NULL OR "metric_value"."evidence_text" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "chk_pillar_score_completeness" CHECK ("sci_pillar_score"."data_completeness" IS NULL OR ("sci_pillar_score"."data_completeness" >= 0 AND "sci_pillar_score"."data_completeness" <= 1));