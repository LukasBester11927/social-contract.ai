CREATE TABLE "email_verification_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"requested_ip" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_verification_token_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "chk_email_verification_expiry" CHECK ("email_verification_token"."expires_at" > "email_verification_token"."created_at")
);
--> statement-breakpoint
ALTER TABLE "email_verification_token" ADD CONSTRAINT "email_verification_token_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_email_verification_user" ON "email_verification_token" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_email_verification_requested" ON "email_verification_token" USING btree ("user_id","created_at");