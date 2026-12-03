-- Phase 2 extensions: the seventeen tables the signed scope excludes.
--
-- Everything the prototype shows and Phase 1 does not build: the dashboard
-- narrative tabs, citizen feedback, the awards and publication library, and
-- the commerce chain from product to entitlement.
--
-- Nothing here alters a Phase 1 table. No ALTER, no DROP, no data migration.
-- Two reasons for it existing at all: a change request can be priced against
-- a schema instead of a picture, and the Phase 1 tables get to prove they
-- survive contact with the full product.
--
-- Hand-written, like 0003 and 0005, because several of the CHECK constraints
-- below carry rules the Drizzle DSL cannot express.

-- ---------------------------------------------------------------------------
-- Reference data with no dependencies
-- ---------------------------------------------------------------------------

CREATE TABLE "award_category" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(50) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"scope_basis" varchar(20) NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "award_category_code_unique" UNIQUE("code"),
	CONSTRAINT "chk_award_category_basis" CHECK ("award_category"."scope_basis" IN ('national', 'provincial', 'type'))
);
--> statement-breakpoint

CREATE TABLE "citizen_survey" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(50) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"cadence" varchar(20) NOT NULL,
	"scale_min" smallint DEFAULT 1 NOT NULL,
	"scale_max" smallint DEFAULT 10 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citizen_survey_code_unique" UNIQUE("code"),
	CONSTRAINT "chk_citizen_survey_cadence" CHECK ("citizen_survey"."cadence" IN ('monthly', 'quarterly', 'annual')),
	CONSTRAINT "chk_citizen_survey_scale" CHECK ("citizen_survey"."scale_max" > "citizen_survey"."scale_min" AND "citizen_survey"."scale_min" >= 0)
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Public content
-- ---------------------------------------------------------------------------

CREATE TABLE "publication" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(160) NOT NULL,
	"title" varchar(250) NOT NULL,
	"abstract" text,
	"publication_type" varchar(40) NOT NULL,
	"published_on" date,
	"reporting_period_id" uuid,
	"index_scope_id" uuid,
	"cover_asset_id" uuid,
	"file_asset_id" uuid,
	"requires_purchase" boolean DEFAULT false NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"download_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publication_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_publication_type" CHECK ("publication"."publication_type" IN ('report', 'brief', 'methodology', 'dataset', 'press')),
	CONSTRAINT "chk_publication_status" CHECK ("publication"."status" IN ('draft', 'published', 'archived')),
	-- A published document must be dated and downloadable. Without the file
	-- the library renders a card whose only button does nothing.
	CONSTRAINT "chk_publication_published" CHECK ("publication"."status" <> 'published' OR ("publication"."published_on" IS NOT NULL AND "publication"."file_asset_id" IS NOT NULL)),
	CONSTRAINT "chk_publication_downloads" CHECK ("publication"."download_count" >= 0)
);
--> statement-breakpoint

CREATE TABLE "municipality_award" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"award_category_id" uuid NOT NULL,
	"municipality_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"province_id" uuid,
	"placement" smallint DEFAULT 1 NOT NULL,
	"citation" text,
	"banner_asset_id" uuid,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_municipality_award_placement" CHECK ("municipality_award"."placement" > 0)
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Dashboard narrative
-- ---------------------------------------------------------------------------

CREATE TABLE "metric_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"metric_definition_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"label" varchar(120) NOT NULL,
	"body" text NOT NULL,
	"evidence_type" varchar(30) NOT NULL,
	"source_reference" text,
	"source_import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_metric_evidence_type" CHECK ("metric_evidence"."evidence_type" IN ('finding', 'context', 'risk', 'source', 'action'))
);
--> statement-breakpoint

CREATE TABLE "scope_insight" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"insight_type" varchar(20) NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"body" text NOT NULL,
	"source_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_scope_insight_type" CHECK ("scope_insight"."insight_type" IN ('strength', 'risk', 'watch', 'opportunity'))
);
--> statement-breakpoint

CREATE TABLE "action_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"metric_definition_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"target_score_delta" numeric(5, 2),
	"target_sci_label" varchar(30),
	"summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "action_plan_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"action_plan_id" uuid NOT NULL,
	"sequence_number" smallint NOT NULL,
	"heading" varchar(120) NOT NULL,
	"body" text NOT NULL,
	-- Which of the workbook's themes this step sits under. No CHECK on the
	-- values: the local workbook groups its metrics under thirteen themes that
	-- do not match its six pillars, and until question 12 settles which
	-- taxonomy is real, constraining the list here would encode a guess.
	"theme" varchar(20) NOT NULL,
	CONSTRAINT "chk_action_plan_item_sequence" CHECK ("action_plan_item"."sequence_number" > 0)
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Citizen feedback. Introduces public PII and needs its own POPIA review
-- before it is switched on.
-- ---------------------------------------------------------------------------

CREATE TABLE "citizen_survey_question" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citizen_survey_id" uuid NOT NULL,
	"sequence_number" smallint NOT NULL,
	"prompt" text NOT NULL,
	"icon_key" varchar(50),
	"is_required" boolean DEFAULT true NOT NULL,
	CONSTRAINT "chk_citizen_survey_question_sequence" CHECK ("citizen_survey_question"."sequence_number" > 0)
);
--> statement-breakpoint

CREATE TABLE "citizen_survey_response" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citizen_survey_id" uuid NOT NULL,
	"municipality_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"respondent_email" "citext" NOT NULL,
	"email_verified_at" timestamp with time zone,
	"captcha_passed" boolean DEFAULT false NOT NULL,
	"consent_given" boolean DEFAULT false NOT NULL,
	"submitted_ip" "inet",
	"user_agent" text,
	-- Set false to exclude a response from the Citizen Score without deleting
	-- it. Deleting would lose the audit trail that says why it was excluded.
	"is_counted" boolean DEFAULT true NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	-- POPIA: no consent, no lawful basis for holding the email address.
	CONSTRAINT "chk_citizen_survey_response_consent" CHECK ("citizen_survey_response"."consent_given")
);
--> statement-breakpoint

CREATE TABLE "citizen_survey_answer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citizen_survey_response_id" uuid NOT NULL,
	"citizen_survey_question_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	-- A static guard only. The real bound is citizen_survey.scale_min and
	-- scale_max, which a CHECK cannot reach across tables. The service layer
	-- enforces the survey's own range; this stops anything absurd.
	CONSTRAINT "chk_citizen_survey_answer_rating" CHECK ("citizen_survey_answer"."rating" BETWEEN 0 AND 100)
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Commerce and entitlement
-- ---------------------------------------------------------------------------

CREATE TABLE "product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sku" varchar(60) NOT NULL,
	"product_type" varchar(30) NOT NULL,
	"index_scope_id" uuid,
	"publication_id" uuid,
	"name" varchar(200) NOT NULL,
	"description" text,
	"price_cents" bigint NOT NULL,
	"currency_code" char(3) DEFAULT 'ZAR' NOT NULL,
	-- Null means perpetual access. A number bounds the entitlement in days
	-- from the moment it is granted.
	"access_days" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sku_unique" UNIQUE("sku"),
	CONSTRAINT "chk_product_type" CHECK ("product"."product_type" IN ('dashboard', 'publication', 'bundle')),
	CONSTRAINT "chk_product_price" CHECK ("product"."price_cents" >= 0),
	CONSTRAINT "chk_product_access_days" CHECK ("product"."access_days" IS NULL OR "product"."access_days" > 0),
	-- A product sells access to exactly one thing, or to a named bundle that
	-- points at neither. Two targets on one row makes the entitlement it
	-- grants ambiguous.
	CONSTRAINT "chk_product_target" CHECK (
		("product"."product_type" = 'dashboard'   AND "product"."index_scope_id" IS NOT NULL AND "product"."publication_id" IS NULL) OR
		("product"."product_type" = 'publication' AND "product"."publication_id" IS NOT NULL AND "product"."index_scope_id" IS NULL) OR
		("product"."product_type" = 'bundle'      AND "product"."index_scope_id" IS NULL     AND "product"."publication_id" IS NULL)
	)
);
--> statement-breakpoint

CREATE TABLE "shopping_cart" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	-- Either a signed-in user or an anonymous session, never neither. A cart
	-- belonging to nobody can never be found again.
	"user_id" uuid,
	"session_key" varchar(64),
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_shopping_cart_status" CHECK ("shopping_cart"."status" IN ('active', 'converted', 'abandoned')),
	CONSTRAINT "chk_shopping_cart_owner" CHECK (num_nonnulls("shopping_cart"."user_id", "shopping_cart"."session_key") >= 1)
);
--> statement-breakpoint

CREATE TABLE "cart_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shopping_cart_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" smallint DEFAULT 1 NOT NULL,
	-- Copied from the product when the item is added, so a price change does
	-- not silently rewrite what someone already has in their cart.
	"unit_price_cents" bigint NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_cart_item_quantity" CHECK ("cart_item"."quantity" > 0),
	CONSTRAINT "chk_cart_item_price" CHECK ("cart_item"."unit_price_cents" >= 0)
);
--> statement-breakpoint

CREATE TABLE "customer_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_number" varchar(30) NOT NULL,
	"user_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"subtotal_cents" bigint NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint NOT NULL,
	"currency_code" char(3) DEFAULT 'ZAR' NOT NULL,
	"payment_provider" varchar(40),
	"payment_reference" varchar(120),
	"paid_at" timestamp with time zone,
	"invoice_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_order_order_number_unique" UNIQUE("order_number"),
	CONSTRAINT "chk_customer_order_status" CHECK ("customer_order"."status" IN ('pending', 'paid', 'failed', 'refunded', 'cancelled')),
	CONSTRAINT "chk_customer_order_amounts" CHECK ("customer_order"."subtotal_cents" >= 0 AND "customer_order"."tax_cents" >= 0),
	-- The arithmetic has to hold. An order whose total does not equal its
	-- parts is a reconciliation problem nobody will find until an audit.
	CONSTRAINT "chk_customer_order_total" CHECK ("customer_order"."total_cents" = "customer_order"."subtotal_cents" + "customer_order"."tax_cents"),
	CONSTRAINT "chk_customer_order_paid" CHECK ("customer_order"."status" <> 'paid' OR "customer_order"."paid_at" IS NOT NULL)
);
--> statement-breakpoint

CREATE TABLE "order_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	-- The product name as it was sold, not a join. Renaming a product must not
	-- rewrite the history of what someone bought.
	"product_name" varchar(200) NOT NULL,
	"quantity" smallint NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"line_total_cents" bigint NOT NULL,
	CONSTRAINT "chk_order_item_quantity" CHECK ("order_item"."quantity" > 0),
	CONSTRAINT "chk_order_item_price" CHECK ("order_item"."unit_price_cents" >= 0),
	CONSTRAINT "chk_order_item_line_total" CHECK ("order_item"."line_total_cents" = "order_item"."unit_price_cents" * "order_item"."quantity")
);
--> statement-breakpoint

CREATE TABLE "entitlement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"index_scope_id" uuid,
	"publication_id" uuid,
	"customer_order_id" uuid,
	"source" varchar(20) NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	-- Null means it does not expire. Set from product.access_days at purchase.
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "chk_entitlement_source" CHECK ("entitlement"."source" IN ('purchase', 'grant', 'trial', 'staff')),
	-- Exactly one target. An entitlement to both a dashboard and a document is
	-- two entitlements, and every access check would have to guess which.
	CONSTRAINT "chk_entitlement_target" CHECK (num_nonnulls("entitlement"."index_scope_id", "entitlement"."publication_id") = 1),
	CONSTRAINT "chk_entitlement_window" CHECK ("entitlement"."expires_at" IS NULL OR "entitlement"."expires_at" > "entitlement"."granted_at"),
	CONSTRAINT "chk_entitlement_purchase" CHECK ("entitlement"."source" <> 'purchase' OR "entitlement"."customer_order_id" IS NOT NULL)
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Foreign keys
-- ---------------------------------------------------------------------------

ALTER TABLE "publication" ADD CONSTRAINT "publication_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_cover_asset_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "media_asset"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_file_asset_id_fk" FOREIGN KEY ("file_asset_id") REFERENCES "media_asset"("id") ON DELETE set null;--> statement-breakpoint

ALTER TABLE "municipality_award" ADD CONSTRAINT "municipality_award_category_id_fk" FOREIGN KEY ("award_category_id") REFERENCES "award_category"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "municipality_award" ADD CONSTRAINT "municipality_award_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "municipality"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "municipality_award" ADD CONSTRAINT "municipality_award_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "municipality_award" ADD CONSTRAINT "municipality_award_province_id_fk" FOREIGN KEY ("province_id") REFERENCES "province"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "municipality_award" ADD CONSTRAINT "municipality_award_banner_asset_id_fk" FOREIGN KEY ("banner_asset_id") REFERENCES "media_asset"("id") ON DELETE set null;--> statement-breakpoint

ALTER TABLE "metric_evidence" ADD CONSTRAINT "metric_evidence_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "metric_evidence" ADD CONSTRAINT "metric_evidence_metric_definition_id_fk" FOREIGN KEY ("metric_definition_id") REFERENCES "metric_definition"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "metric_evidence" ADD CONSTRAINT "metric_evidence_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "metric_evidence" ADD CONSTRAINT "metric_evidence_source_import_id_fk" FOREIGN KEY ("source_import_id") REFERENCES "dataset_import"("id") ON DELETE set null;--> statement-breakpoint

ALTER TABLE "scope_insight" ADD CONSTRAINT "scope_insight_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "scope_insight" ADD CONSTRAINT "scope_insight_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "action_plan" ADD CONSTRAINT "action_plan_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "action_plan" ADD CONSTRAINT "action_plan_metric_definition_id_fk" FOREIGN KEY ("metric_definition_id") REFERENCES "metric_definition"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "action_plan" ADD CONSTRAINT "action_plan_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "action_plan_item" ADD CONSTRAINT "action_plan_item_action_plan_id_fk" FOREIGN KEY ("action_plan_id") REFERENCES "action_plan"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "citizen_survey_question" ADD CONSTRAINT "citizen_survey_question_survey_id_fk" FOREIGN KEY ("citizen_survey_id") REFERENCES "citizen_survey"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "citizen_survey_response" ADD CONSTRAINT "citizen_survey_response_survey_id_fk" FOREIGN KEY ("citizen_survey_id") REFERENCES "citizen_survey"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "citizen_survey_response" ADD CONSTRAINT "citizen_survey_response_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "municipality"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "citizen_survey_response" ADD CONSTRAINT "citizen_survey_response_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "reporting_period"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "citizen_survey_answer" ADD CONSTRAINT "citizen_survey_answer_response_id_fk" FOREIGN KEY ("citizen_survey_response_id") REFERENCES "citizen_survey_response"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "citizen_survey_answer" ADD CONSTRAINT "citizen_survey_answer_question_id_fk" FOREIGN KEY ("citizen_survey_question_id") REFERENCES "citizen_survey_question"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "product" ADD CONSTRAINT "product_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_publication_id_fk" FOREIGN KEY ("publication_id") REFERENCES "publication"("id") ON DELETE restrict;--> statement-breakpoint

ALTER TABLE "shopping_cart" ADD CONSTRAINT "shopping_cart_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade;--> statement-breakpoint

ALTER TABLE "cart_item" ADD CONSTRAINT "cart_item_shopping_cart_id_fk" FOREIGN KEY ("shopping_cart_id") REFERENCES "shopping_cart"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "cart_item" ADD CONSTRAINT "cart_item_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE restrict;--> statement-breakpoint

ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_invoice_asset_id_fk" FOREIGN KEY ("invoice_asset_id") REFERENCES "media_asset"("id") ON DELETE set null;--> statement-breakpoint

ALTER TABLE "order_item" ADD CONSTRAINT "order_item_customer_order_id_fk" FOREIGN KEY ("customer_order_id") REFERENCES "customer_order"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE restrict;--> statement-breakpoint

ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "index_scope"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_publication_id_fk" FOREIGN KEY ("publication_id") REFERENCES "publication"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_customer_order_id_fk" FOREIGN KEY ("customer_order_id") REFERENCES "customer_order"("id") ON DELETE set null;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Indexes and grain
-- ---------------------------------------------------------------------------

-- Publications: the library lists newest first, filtered by type and status.
CREATE INDEX "idx_publication_listing" ON "publication" ("status", "published_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_publication_type" ON "publication" ("publication_type");--> statement-breakpoint
CREATE INDEX "idx_publication_scope" ON "publication" ("index_scope_id");--> statement-breakpoint

-- One winner per placement, per category, per period, per province. Without
-- this two rows can both claim first place in the Eastern Cape.
CREATE UNIQUE INDEX "uq_municipality_award_placement" ON "municipality_award"
    ("award_category_id", "reporting_period_id", coalesce("province_id", '00000000-0000-0000-0000-000000000000'::uuid), "placement");--> statement-breakpoint
CREATE INDEX "idx_municipality_award_municipality" ON "municipality_award" ("municipality_id", "reporting_period_id");--> statement-breakpoint

-- Evidence blocks are an ordered list per metric per period.
CREATE UNIQUE INDEX "uq_metric_evidence_order" ON "metric_evidence"
    ("index_scope_id", "metric_definition_id", "reporting_period_id", "display_order");--> statement-breakpoint
CREATE INDEX "idx_metric_evidence_lookup" ON "metric_evidence"
    ("index_scope_id", "reporting_period_id", "metric_definition_id");--> statement-breakpoint

CREATE UNIQUE INDEX "uq_scope_insight_order" ON "scope_insight"
    ("index_scope_id", "reporting_period_id", "insight_type", "display_order");--> statement-breakpoint

-- One plan per metric per scope per period, matching the grain of the score
-- it is a plan for.
CREATE UNIQUE INDEX "uq_action_plan_grain" ON "action_plan"
    ("index_scope_id", "metric_definition_id", "reporting_period_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_action_plan_item_sequence" ON "action_plan_item"
    ("action_plan_id", "sequence_number");--> statement-breakpoint

CREATE UNIQUE INDEX "uq_citizen_survey_question_sequence" ON "citizen_survey_question"
    ("citizen_survey_id", "sequence_number");--> statement-breakpoint

-- One response per person per municipality per period. citext makes the email
-- comparison case-insensitive, so Thandi@ and thandi@ are the same person.
CREATE UNIQUE INDEX "uq_citizen_survey_response_once" ON "citizen_survey_response"
    ("citizen_survey_id", "municipality_id", "reporting_period_id", "respondent_email");--> statement-breakpoint
CREATE INDEX "idx_citizen_survey_response_counting" ON "citizen_survey_response"
    ("municipality_id", "reporting_period_id") WHERE "is_counted";--> statement-breakpoint

CREATE UNIQUE INDEX "uq_citizen_survey_answer_once" ON "citizen_survey_answer"
    ("citizen_survey_response_id", "citizen_survey_question_id");--> statement-breakpoint

CREATE INDEX "idx_product_active" ON "product" ("is_active", "product_type") WHERE "is_active";--> statement-breakpoint

-- At most one active cart per signed-in user, and one per anonymous session.
-- Two active carts means the drawer shows one and checkout charges the other.
CREATE UNIQUE INDEX "uq_shopping_cart_active_user" ON "shopping_cart" ("user_id")
    WHERE "status" = 'active' AND "user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_shopping_cart_active_session" ON "shopping_cart" ("session_key")
    WHERE "status" = 'active' AND "session_key" IS NOT NULL;--> statement-breakpoint

-- One line per product in a cart. Adding the same dashboard twice bumps the
-- quantity instead of creating a second row.
CREATE UNIQUE INDEX "uq_cart_item_product" ON "cart_item" ("shopping_cart_id", "product_id");--> statement-breakpoint

CREATE INDEX "idx_customer_order_user" ON "customer_order" ("user_id", "created_at" DESC);--> statement-breakpoint
CREATE INDEX "idx_order_item_order" ON "order_item" ("customer_order_id");--> statement-breakpoint

-- The access check: everything a user currently holds. Partial, because a
-- revoked entitlement is history and never grants anything.
CREATE INDEX "idx_entitlement_active" ON "entitlement" ("user_id", "index_scope_id")
    WHERE "revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_entitlement_publication" ON "entitlement" ("user_id", "publication_id")
    WHERE "revoked_at" IS NULL;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Triggers. set_updated_at() already exists from 0003.
-- ---------------------------------------------------------------------------

CREATE TRIGGER trg_publication_updated_at BEFORE UPDATE ON publication
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_metric_evidence_updated_at BEFORE UPDATE ON metric_evidence
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_scope_insight_updated_at BEFORE UPDATE ON scope_insight
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_action_plan_updated_at BEFORE UPDATE ON action_plan
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_shopping_cart_updated_at BEFORE UPDATE ON shopping_cart
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_customer_order_updated_at BEFORE UPDATE ON customer_order
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
