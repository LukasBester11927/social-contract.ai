CREATE TABLE "auth_login_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_attempted" "citext",
	"user_id" uuid,
	"ip_address" "inet",
	"user_agent" text,
	"was_successful" boolean NOT NULL,
	"failure_reason" varchar(50),
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_asset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" varchar(255) NOT NULL,
	"filename" varchar(255) NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"alt_text" varchar(255),
	"uploaded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_asset_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "chk_media_asset_size" CHECK ("media_asset"."byte_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "password_reset_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"requested_ip" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_token_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "chk_password_reset_expiry" CHECK ("password_reset_token"."expires_at" > "password_reset_token"."created_at")
);
--> statement-breakpoint
CREATE TABLE "user_invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" "citext" NOT NULL,
	"role" "user_role" DEFAULT 'consumer' NOT NULL,
	"invited_by_user_id" uuid,
	"token_hash" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_invitation_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "chk_user_invitation_expiry" CHECK ("user_invitation"."expires_at" > "user_invitation"."created_at")
);
--> statement-breakpoint
CREATE TABLE "country" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"iso_code" char(2) NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"currency_code" char(3) DEFAULT 'ZAR' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "country_iso_code_unique" UNIQUE("iso_code"),
	CONSTRAINT "country_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "index_scope" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_type" varchar(20) NOT NULL,
	"country_id" uuid NOT NULL,
	"province_id" uuid,
	"municipality_id" uuid,
	"slug" varchar(160) NOT NULL,
	"display_name" varchar(160) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "index_scope_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_index_scope_type" CHECK ("index_scope"."scope_type" IN ('national', 'provincial', 'municipal')),
	CONSTRAINT "chk_index_scope_shape" CHECK (("index_scope"."scope_type" = 'national'   AND "index_scope"."province_id" IS NULL     AND "index_scope"."municipality_id" IS NULL) OR
          ("index_scope"."scope_type" = 'provincial' AND "index_scope"."province_id" IS NOT NULL AND "index_scope"."municipality_id" IS NULL) OR
          ("index_scope"."scope_type" = 'municipal'  AND "index_scope"."province_id" IS NULL     AND "index_scope"."municipality_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "municipality" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"demarcation_code" varchar(10) NOT NULL,
	"name" varchar(150) NOT NULL,
	"slug" varchar(150) NOT NULL,
	"province_id" uuid NOT NULL,
	"municipality_type_id" uuid NOT NULL,
	"district_municipality_id" uuid,
	"logo_asset_id" uuid,
	"seat_town" varchar(150),
	"website_url" varchar(255),
	"map_url" varchar(500),
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"population" integer,
	"household_count" integer,
	"summary" text,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "municipality_demarcation_code_unique" UNIQUE("demarcation_code"),
	CONSTRAINT "municipality_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_municipality_not_own_district" CHECK ("municipality"."district_municipality_id" IS NULL OR "municipality"."district_municipality_id" <> "municipality"."id"),
	CONSTRAINT "chk_municipality_latitude" CHECK ("municipality"."latitude" IS NULL OR "municipality"."latitude" BETWEEN -90 AND 90),
	CONSTRAINT "chk_municipality_longitude" CHECK ("municipality"."longitude" IS NULL OR "municipality"."longitude" BETWEEN -180 AND 180),
	CONSTRAINT "chk_municipality_population" CHECK ("municipality"."population" IS NULL OR "municipality"."population" >= 0)
);
--> statement-breakpoint
CREATE TABLE "municipality_type" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(100) NOT NULL,
	"short_label" varchar(20) NOT NULL,
	"category_letter" char(1) NOT NULL,
	"description" text,
	"display_order" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "municipality_type_code_unique" UNIQUE("code"),
	CONSTRAINT "chk_municipality_type_letter" CHECK ("municipality_type"."category_letter" IN ('A', 'B', 'C'))
);
--> statement-breakpoint
CREATE TABLE "province" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_id" uuid NOT NULL,
	"code" varchar(10) NOT NULL,
	"abbreviation" varchar(5) NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "province_code_unique" UNIQUE("code"),
	CONSTRAINT "province_name_unique" UNIQUE("name"),
	CONSTRAINT "province_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "reporting_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_type" varchar(16) NOT NULL,
	"label" varchar(20) NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"calendar_year" smallint NOT NULL,
	"month_number" smallint,
	"is_current" boolean DEFAULT false NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reporting_period_label_unique" UNIQUE("label"),
	CONSTRAINT "chk_reporting_period_type" CHECK ("reporting_period"."period_type" IN ('financial_year', 'annual', 'monthly')),
	CONSTRAINT "chk_reporting_period_range" CHECK ("reporting_period"."period_end" > "reporting_period"."period_start"),
	CONSTRAINT "chk_reporting_period_month" CHECK (("reporting_period"."period_type" <> 'monthly' AND "reporting_period"."month_number" IS NULL) OR
          ("reporting_period"."period_type" =  'monthly' AND "reporting_period"."month_number" BETWEEN 1 AND 12))
);
--> statement-breakpoint
CREATE TABLE "score_band" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(60) NOT NULL,
	"description" text,
	"min_score" numeric(4, 2) NOT NULL,
	"max_score" numeric(4, 2) NOT NULL,
	"colour_token" varchar(30) NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "score_band_code_unique" UNIQUE("code"),
	CONSTRAINT "chk_score_band_range" CHECK ("score_band"."max_score" > "score_band"."min_score"),
	CONSTRAINT "chk_score_band_bounds" CHECK ("score_band"."min_score" >= 0 AND "score_band"."max_score" <= 10)
);
--> statement-breakpoint
CREATE TABLE "metric_definition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(80) NOT NULL,
	"name" varchar(250) NOT NULL,
	"short_name" varchar(80),
	"description" text,
	"metric_type" varchar(20) DEFAULT 'sci_metric' NOT NULL,
	"theme" varchar(60),
	"unit" varchar(30) DEFAULT 'score' NOT NULL,
	"direction" varchar(20) DEFAULT 'higher_is_better' NOT NULL,
	"scale_min" numeric(18, 4) DEFAULT '0' NOT NULL,
	"scale_max" numeric(18, 4) DEFAULT '10' NOT NULL,
	"decimal_places" smallint DEFAULT 1 NOT NULL,
	"icon_key" varchar(50),
	"methodology_note" text,
	"source_reference" text,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "metric_definition_code_unique" UNIQUE("code"),
	CONSTRAINT "chk_metric_definition_type" CHECK ("metric_definition"."metric_type" IN ('sci_metric', 'context_indicator')),
	CONSTRAINT "chk_metric_definition_unit" CHECK ("metric_definition"."unit" IN ('score', 'percent', 'rand', 'days', 'months', 'count', 'index', 'ratio', 'status')),
	CONSTRAINT "chk_metric_definition_direction" CHECK ("metric_definition"."direction" IN ('higher_is_better', 'lower_is_better')),
	CONSTRAINT "chk_metric_definition_scale" CHECK ("metric_definition"."scale_max" > "metric_definition"."scale_min"),
	CONSTRAINT "chk_metric_definition_decimals" CHECK ("metric_definition"."decimal_places" BETWEEN 0 AND 6),
	CONSTRAINT "chk_metric_definition_sci_scale" CHECK ("metric_definition"."metric_type" <> 'sci_metric' OR ("metric_definition"."scale_min" = 0 AND "metric_definition"."scale_max" = 10))
);
--> statement-breakpoint
CREATE TABLE "pillar" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(50) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"icon_key" varchar(50),
	"colour_token" varchar(30),
	"display_order" smallint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "pillar_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "scorecard_model" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(40) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"municipality_type_id" uuid,
	"version" varchar(20) DEFAULT '1.0' NOT NULL,
	"effective_from" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scorecard_model_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "scorecard_model_metric" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scorecard_model_id" uuid NOT NULL,
	"metric_definition_id" uuid NOT NULL,
	"pillar_id" uuid,
	"metric_number" smallint,
	"display_order" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "chk_model_metric_number" CHECK ("scorecard_model_metric"."metric_number" IS NULL OR "scorecard_model_metric"."metric_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "scorecard_model_pillar" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scorecard_model_id" uuid NOT NULL,
	"pillar_id" uuid NOT NULL,
	"weight" numeric(6, 4) NOT NULL,
	"display_label" varchar(120),
	"display_order" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "chk_model_pillar_weight" CHECK ("scorecard_model_pillar"."weight" > 0 AND "scorecard_model_pillar"."weight" <= 1)
);
--> statement-breakpoint
CREATE TABLE "dataset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"source_type" varchar(20) NOT NULL,
	"source_uri" text,
	"schema_version" varchar(20) DEFAULT '1.0' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dataset_name_unique" UNIQUE("name"),
	CONSTRAINT "chk_dataset_source_type" CHECK ("dataset"."source_type" IN ('csv', 'google_sheet', 'workbook'))
);
--> statement-breakpoint
CREATE TABLE "dataset_import" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_id" uuid NOT NULL,
	"workbook_template_id" uuid,
	"reporting_period_id" uuid NOT NULL,
	"index_scope_id" uuid,
	"uploaded_by_user_id" uuid,
	"source_asset_id" uuid,
	"source_filename" varchar(255),
	"file_checksum" varchar(64),
	"row_count" integer DEFAULT 0 NOT NULL,
	"accepted_row_count" integer DEFAULT 0 NOT NULL,
	"rejected_row_count" integer DEFAULT 0 NOT NULL,
	"warning_count" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"error_summary" text,
	"notes" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "chk_dataset_import_status" CHECK ("dataset_import"."status" IN ('pending', 'validating', 'failed', 'applied', 'rolled_back')),
	CONSTRAINT "chk_dataset_import_counts" CHECK ("dataset_import"."row_count" >= 0 AND "dataset_import"."accepted_row_count" >= 0 AND "dataset_import"."rejected_row_count" >= 0
          AND "dataset_import"."warning_count" >= 0
          AND "dataset_import"."accepted_row_count" + "dataset_import"."rejected_row_count" <= "dataset_import"."row_count"),
	CONSTRAINT "chk_dataset_import_completion" CHECK ("dataset_import"."completed_at" IS NULL OR "dataset_import"."completed_at" >= "dataset_import"."started_at")
);
--> statement-breakpoint
CREATE TABLE "dataset_import_error" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_import_id" uuid NOT NULL,
	"severity" varchar(10) DEFAULT 'error' NOT NULL,
	"sheet_name" varchar(80),
	"row_number" integer,
	"column_name" varchar(80),
	"raw_value" text,
	"error_code" varchar(50) NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_import_error_severity" CHECK ("dataset_import_error"."severity" IN ('error', 'warning')),
	CONSTRAINT "chk_import_error_row" CHECK ("dataset_import_error"."row_number" IS NULL OR "dataset_import_error"."row_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "workbook_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(40) NOT NULL,
	"name" varchar(150) NOT NULL,
	"scorecard_model_id" uuid NOT NULL,
	"version" varchar(20) DEFAULT '1.0' NOT NULL,
	"sheet_map" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workbook_template_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "metric_value" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"metric_definition_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"score" numeric(4, 2),
	"raw_value" numeric(18, 4),
	"evidence_text" text,
	"interpretation" text,
	"source_reference" text,
	"data_status" varchar(20) DEFAULT 'reported' NOT NULL,
	"basis" varchar(20) DEFAULT 'actual' NOT NULL,
	"source_import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_metric_value_status" CHECK ("metric_value"."data_status" IN ('reported', 'not_available', 'not_applicable')),
	CONSTRAINT "chk_metric_value_basis" CHECK ("metric_value"."basis" IN ('actual', 'backcast', 'estimate')),
	CONSTRAINT "chk_metric_value_score_range" CHECK ("metric_value"."score" IS NULL OR ("metric_value"."score" >= 0 AND "metric_value"."score" <= 10)),
	CONSTRAINT "chk_metric_value_reported_has_value" CHECK ("metric_value"."data_status" <> 'reported'
          OR "metric_value"."score" IS NOT NULL OR "metric_value"."raw_value" IS NOT NULL OR "metric_value"."evidence_text" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "sci_pillar_score" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"pillar_id" uuid NOT NULL,
	"score" numeric(4, 2) NOT NULL,
	"weight_applied" numeric(6, 4),
	"weighted_score" numeric(6, 4),
	"score_band_id" uuid,
	"basis" varchar(20) DEFAULT 'actual' NOT NULL,
	"judgement" text,
	"key_update" text,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"source_import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pillar_score_range" CHECK ("sci_pillar_score"."score" >= 0 AND "sci_pillar_score"."score" <= 10),
	CONSTRAINT "chk_pillar_score_weight" CHECK ("sci_pillar_score"."weight_applied" IS NULL OR ("sci_pillar_score"."weight_applied" > 0 AND "sci_pillar_score"."weight_applied" <= 1)),
	CONSTRAINT "chk_pillar_score_basis" CHECK ("sci_pillar_score"."basis" IN ('actual', 'backcast', 'estimate'))
);
--> statement-breakpoint
CREATE TABLE "sci_score" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"index_scope_id" uuid NOT NULL,
	"reporting_period_id" uuid NOT NULL,
	"scorecard_model_id" uuid,
	"overall_score" numeric(4, 2) NOT NULL,
	"score_band_id" uuid,
	"classification" varchar(200),
	"basis" varchar(20) DEFAULT 'actual' NOT NULL,
	"national_rank" integer,
	"provincial_rank" integer,
	"type_rank" integer,
	"national_cohort_size" integer,
	"previous_overall_score" numeric(4, 2),
	"score_change" numeric(5, 2),
	"report_date" date,
	"risk_posture" text,
	"primary_upgrade_driver" text,
	"primary_risk_discount" text,
	"evidence_base" text,
	"executive_judgement" text,
	"movement_interpretation" text,
	"method_note" text,
	"is_published" boolean DEFAULT false NOT NULL,
	"source_import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_sci_score_range" CHECK ("sci_score"."overall_score" >= 0 AND "sci_score"."overall_score" <= 10),
	CONSTRAINT "chk_sci_score_previous" CHECK ("sci_score"."previous_overall_score" IS NULL OR ("sci_score"."previous_overall_score" >= 0 AND "sci_score"."previous_overall_score" <= 10)),
	CONSTRAINT "chk_sci_score_basis" CHECK ("sci_score"."basis" IN ('actual', 'backcast', 'estimate')),
	CONSTRAINT "chk_sci_score_ranks" CHECK (("sci_score"."national_rank"   IS NULL OR "sci_score"."national_rank"   > 0)
      AND ("sci_score"."provincial_rank" IS NULL OR "sci_score"."provincial_rank" > 0)
      AND ("sci_score"."type_rank"       IS NULL OR "sci_score"."type_rank"       > 0)),
	CONSTRAINT "chk_sci_score_cohort" CHECK ("sci_score"."national_cohort_size" IS NULL OR "sci_score"."national_rank" IS NULL
          OR "sci_score"."national_rank" <= "sci_score"."national_cohort_size")
);
--> statement-breakpoint
CREATE TABLE "contact_enquiry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(150) NOT NULL,
	"email" "citext" NOT NULL,
	"phone" varchar(30),
	"organisation" varchar(150),
	"subject" varchar(200),
	"message" text NOT NULL,
	"enquiry_type" varchar(50),
	"municipality_id" uuid,
	"source_page" varchar(255),
	"consent_given" boolean DEFAULT false NOT NULL,
	"submitted_ip" "inet",
	"status" varchar(20) DEFAULT 'new' NOT NULL,
	"responded_by_user_id" uuid,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_contact_enquiry_status" CHECK ("contact_enquiry"."status" IN ('new', 'read', 'responded', 'archived')),
	CONSTRAINT "chk_contact_enquiry_type" CHECK ("contact_enquiry"."enquiry_type" IS NULL OR "contact_enquiry"."enquiry_type" IN ('general', 'data', 'media', 'partnership'))
);
--> statement-breakpoint
CREATE TABLE "content_page" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(200) NOT NULL,
	"page_type" varchar(20) DEFAULT 'content' NOT NULL,
	"body" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"meta_title" varchar(200),
	"meta_description" varchar(320),
	"og_image_asset_id" uuid,
	"show_in_nav" boolean DEFAULT false NOT NULL,
	"nav_label" varchar(60),
	"nav_order" smallint DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_page_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_content_page_type" CHECK ("content_page"."page_type" IN ('home', 'content', 'legal')),
	CONSTRAINT "chk_content_page_status" CHECK ("content_page"."status" IN ('draft', 'published')),
	CONSTRAINT "chk_content_page_published" CHECK ("content_page"."status" <> 'published' OR "content_page"."published_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(50) NOT NULL,
	"entity_type" varchar(80) NOT NULL,
	"entity_id" uuid,
	"before_data" jsonb,
	"after_data" jsonb,
	"ip_address" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_setting" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(80) NOT NULL,
	"value" text,
	"value_type" varchar(20) DEFAULT 'string' NOT NULL,
	"description" text,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_setting_key_unique" UNIQUE("key"),
	CONSTRAINT "chk_system_setting_value_type" CHECK ("system_setting"."value_type" IN ('string', 'integer', 'boolean', 'json'))
);
--> statement-breakpoint
ALTER TABLE "auth_login_attempt" ADD CONSTRAINT "auth_login_attempt_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_token" ADD CONSTRAINT "password_reset_token_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitation" ADD CONSTRAINT "user_invitation_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitation" ADD CONSTRAINT "user_invitation_accepted_user_id_users_id_fk" FOREIGN KEY ("accepted_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "index_scope" ADD CONSTRAINT "index_scope_country_id_country_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."country"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "index_scope" ADD CONSTRAINT "index_scope_province_id_province_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."province"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "index_scope" ADD CONSTRAINT "index_scope_municipality_id_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "public"."municipality"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "municipality" ADD CONSTRAINT "municipality_province_id_province_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."province"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "municipality" ADD CONSTRAINT "municipality_municipality_type_id_municipality_type_id_fk" FOREIGN KEY ("municipality_type_id") REFERENCES "public"."municipality_type"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "municipality" ADD CONSTRAINT "municipality_district_municipality_id_municipality_id_fk" FOREIGN KEY ("district_municipality_id") REFERENCES "public"."municipality"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "municipality" ADD CONSTRAINT "municipality_logo_asset_id_media_asset_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "province" ADD CONSTRAINT "province_country_id_country_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."country"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model" ADD CONSTRAINT "scorecard_model_municipality_type_id_municipality_type_id_fk" FOREIGN KEY ("municipality_type_id") REFERENCES "public"."municipality_type"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model_metric" ADD CONSTRAINT "scorecard_model_metric_scorecard_model_id_scorecard_model_id_fk" FOREIGN KEY ("scorecard_model_id") REFERENCES "public"."scorecard_model"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model_metric" ADD CONSTRAINT "scorecard_model_metric_metric_definition_id_metric_definition_id_fk" FOREIGN KEY ("metric_definition_id") REFERENCES "public"."metric_definition"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model_metric" ADD CONSTRAINT "scorecard_model_metric_pillar_id_pillar_id_fk" FOREIGN KEY ("pillar_id") REFERENCES "public"."pillar"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model_pillar" ADD CONSTRAINT "scorecard_model_pillar_scorecard_model_id_scorecard_model_id_fk" FOREIGN KEY ("scorecard_model_id") REFERENCES "public"."scorecard_model"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_model_pillar" ADD CONSTRAINT "scorecard_model_pillar_pillar_id_pillar_id_fk" FOREIGN KEY ("pillar_id") REFERENCES "public"."pillar"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_dataset_id_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."dataset"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_workbook_template_id_workbook_template_id_fk" FOREIGN KEY ("workbook_template_id") REFERENCES "public"."workbook_template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_reporting_period_id_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "public"."reporting_period"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_index_scope_id_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "public"."index_scope"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import" ADD CONSTRAINT "dataset_import_source_asset_id_media_asset_id_fk" FOREIGN KEY ("source_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_import_error" ADD CONSTRAINT "dataset_import_error_dataset_import_id_dataset_import_id_fk" FOREIGN KEY ("dataset_import_id") REFERENCES "public"."dataset_import"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workbook_template" ADD CONSTRAINT "workbook_template_scorecard_model_id_scorecard_model_id_fk" FOREIGN KEY ("scorecard_model_id") REFERENCES "public"."scorecard_model"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "metric_value_index_scope_id_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "public"."index_scope"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "metric_value_metric_definition_id_metric_definition_id_fk" FOREIGN KEY ("metric_definition_id") REFERENCES "public"."metric_definition"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "metric_value_reporting_period_id_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "public"."reporting_period"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_value" ADD CONSTRAINT "metric_value_source_import_id_dataset_import_id_fk" FOREIGN KEY ("source_import_id") REFERENCES "public"."dataset_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "sci_pillar_score_index_scope_id_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "public"."index_scope"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "sci_pillar_score_reporting_period_id_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "public"."reporting_period"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "sci_pillar_score_pillar_id_pillar_id_fk" FOREIGN KEY ("pillar_id") REFERENCES "public"."pillar"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "sci_pillar_score_score_band_id_score_band_id_fk" FOREIGN KEY ("score_band_id") REFERENCES "public"."score_band"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_pillar_score" ADD CONSTRAINT "sci_pillar_score_source_import_id_dataset_import_id_fk" FOREIGN KEY ("source_import_id") REFERENCES "public"."dataset_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_score" ADD CONSTRAINT "sci_score_index_scope_id_index_scope_id_fk" FOREIGN KEY ("index_scope_id") REFERENCES "public"."index_scope"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_score" ADD CONSTRAINT "sci_score_reporting_period_id_reporting_period_id_fk" FOREIGN KEY ("reporting_period_id") REFERENCES "public"."reporting_period"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_score" ADD CONSTRAINT "sci_score_scorecard_model_id_scorecard_model_id_fk" FOREIGN KEY ("scorecard_model_id") REFERENCES "public"."scorecard_model"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_score" ADD CONSTRAINT "sci_score_score_band_id_score_band_id_fk" FOREIGN KEY ("score_band_id") REFERENCES "public"."score_band"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sci_score" ADD CONSTRAINT "sci_score_source_import_id_dataset_import_id_fk" FOREIGN KEY ("source_import_id") REFERENCES "public"."dataset_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_enquiry" ADD CONSTRAINT "contact_enquiry_municipality_id_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "public"."municipality"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_enquiry" ADD CONSTRAINT "contact_enquiry_responded_by_user_id_users_id_fk" FOREIGN KEY ("responded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_og_image_asset_id_media_asset_id_fk" FOREIGN KEY ("og_image_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_setting" ADD CONSTRAINT "system_setting_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_login_attempt_email" ON "auth_login_attempt" USING btree ("email_attempted","attempted_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_login_attempt_ip" ON "auth_login_attempt" USING btree ("ip_address","attempted_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_password_reset_user" ON "password_reset_token" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_user_invitation_email" ON "user_invitation" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_index_scope_national" ON "index_scope" USING btree ("country_id") WHERE "index_scope"."scope_type" = 'national';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_index_scope_provincial" ON "index_scope" USING btree ("province_id") WHERE "index_scope"."scope_type" = 'provincial';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_index_scope_municipal" ON "index_scope" USING btree ("municipality_id") WHERE "index_scope"."scope_type" = 'municipal';--> statement-breakpoint
CREATE INDEX "idx_index_scope_type" ON "index_scope" USING btree ("scope_type");--> statement-breakpoint
CREATE INDEX "idx_municipality_province" ON "municipality" USING btree ("province_id");--> statement-breakpoint
CREATE INDEX "idx_municipality_type" ON "municipality" USING btree ("municipality_type_id");--> statement-breakpoint
CREATE INDEX "idx_municipality_district" ON "municipality" USING btree ("district_municipality_id");--> statement-breakpoint
CREATE INDEX "idx_municipality_published" ON "municipality" USING btree ("is_published") WHERE "municipality"."is_published";--> statement-breakpoint
CREATE INDEX "idx_municipality_name_trgm" ON "municipality" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_province_country" ON "province" USING btree ("country_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_reporting_period_current" ON "reporting_period" USING btree ("is_current") WHERE "reporting_period"."is_current";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_reporting_period_shape" ON "reporting_period" USING btree ("period_type","calendar_year",coalesce("month_number", 0));--> statement-breakpoint
CREATE INDEX "idx_reporting_period_year" ON "reporting_period" USING btree ("calendar_year");--> statement-breakpoint
CREATE INDEX "idx_metric_definition_type" ON "metric_definition" USING btree ("metric_type","display_order");--> statement-breakpoint
CREATE INDEX "idx_metric_definition_theme" ON "metric_definition" USING btree ("theme");--> statement-breakpoint
CREATE INDEX "idx_scorecard_model_type" ON "scorecard_model" USING btree ("municipality_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_model_metric" ON "scorecard_model_metric" USING btree ("scorecard_model_id","metric_definition_id");--> statement-breakpoint
CREATE INDEX "idx_model_metric_model" ON "scorecard_model_metric" USING btree ("scorecard_model_id","display_order");--> statement-breakpoint
CREATE INDEX "idx_model_metric_pillar" ON "scorecard_model_metric" USING btree ("pillar_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_model_pillar" ON "scorecard_model_pillar" USING btree ("scorecard_model_id","pillar_id");--> statement-breakpoint
CREATE INDEX "idx_model_pillar_model" ON "scorecard_model_pillar" USING btree ("scorecard_model_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_dataset_single_active" ON "dataset" USING btree ("is_active") WHERE "dataset"."is_active";--> statement-breakpoint
CREATE INDEX "idx_dataset_import_period" ON "dataset_import" USING btree ("dataset_id","reporting_period_id");--> statement-breakpoint
CREATE INDEX "idx_dataset_import_scope" ON "dataset_import" USING btree ("index_scope_id");--> statement-breakpoint
CREATE INDEX "idx_dataset_import_status" ON "dataset_import" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_dataset_import_checksum" ON "dataset_import" USING btree ("file_checksum") WHERE "dataset_import"."file_checksum" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_import_error_import" ON "dataset_import_error" USING btree ("dataset_import_id","severity");--> statement-breakpoint
CREATE INDEX "idx_workbook_template_model" ON "workbook_template" USING btree ("scorecard_model_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_metric_value_grain" ON "metric_value" USING btree ("index_scope_id","metric_definition_id","reporting_period_id");--> statement-breakpoint
CREATE INDEX "idx_metric_value_period_metric" ON "metric_value" USING btree ("reporting_period_id","metric_definition_id");--> statement-breakpoint
CREATE INDEX "idx_metric_value_scope_period" ON "metric_value" USING btree ("index_scope_id","reporting_period_id");--> statement-breakpoint
CREATE INDEX "idx_metric_value_import" ON "metric_value" USING btree ("source_import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pillar_score_grain" ON "sci_pillar_score" USING btree ("index_scope_id","reporting_period_id","pillar_id");--> statement-breakpoint
CREATE INDEX "idx_pillar_score_period" ON "sci_pillar_score" USING btree ("reporting_period_id","pillar_id");--> statement-breakpoint
CREATE INDEX "idx_pillar_score_scope" ON "sci_pillar_score" USING btree ("index_scope_id","reporting_period_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sci_score_grain" ON "sci_score" USING btree ("index_scope_id","reporting_period_id");--> statement-breakpoint
CREATE INDEX "idx_sci_score_leaderboard" ON "sci_score" USING btree ("reporting_period_id","overall_score" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_sci_score_published" ON "sci_score" USING btree ("reporting_period_id") WHERE "sci_score"."is_published";--> statement-breakpoint
CREATE INDEX "idx_sci_score_import" ON "sci_score" USING btree ("source_import_id");--> statement-breakpoint
CREATE INDEX "idx_sci_score_model" ON "sci_score" USING btree ("scorecard_model_id");--> statement-breakpoint
CREATE INDEX "idx_contact_enquiry_status" ON "contact_enquiry" USING btree ("status","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_contact_enquiry_created" ON "contact_enquiry" USING btree ("created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_content_page_nav" ON "content_page" USING btree ("nav_order") WHERE "content_page"."show_in_nav";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_content_page_single_home" ON "content_page" USING btree ("page_type") WHERE "content_page"."page_type" = 'home';--> statement-breakpoint
CREATE INDEX "idx_audit_log_entity" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_audit_log_actor" ON "audit_log" USING btree ("actor_user_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "idx_audit_log_time" ON "audit_log" USING btree ("created_at" DESC NULLS FIRST);