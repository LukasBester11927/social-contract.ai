ALTER TABLE "reporting_period" DROP CONSTRAINT "chk_reporting_period_type";--> statement-breakpoint
ALTER TABLE "reporting_period" DROP CONSTRAINT "chk_reporting_period_month";--> statement-breakpoint
DROP INDEX "uq_reporting_period_shape";--> statement-breakpoint
DROP INDEX "idx_reporting_period_year";--> statement-breakpoint
ALTER TABLE "reporting_period" DROP COLUMN "period_type";--> statement-breakpoint
ALTER TABLE "reporting_period" DROP COLUMN "calendar_year";--> statement-breakpoint
ALTER TABLE "reporting_period" DROP COLUMN "month_number";--> statement-breakpoint
-- Hand-added: every label becomes the range it names, the shape `periodLabel`
-- writes. `2024/25` was a name for 2024-07-01 to 2025-06-30 that only the
-- financial-year periods had, and the uploads filed beside them were already
-- labelled by their dates. Explicit to_char rather than ::text, so the result
-- does not depend on the session's DateStyle.
UPDATE "reporting_period"
SET "label" = to_char("period_start", 'YYYY-MM-DD') || ' to ' || to_char("period_end", 'YYYY-MM-DD');
