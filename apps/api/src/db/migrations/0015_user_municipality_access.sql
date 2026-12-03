CREATE TABLE "user_invitation_municipality" (
	"invitation_id" uuid NOT NULL,
	"municipality_id" uuid NOT NULL,
	CONSTRAINT "pk_user_invitation_municipality" PRIMARY KEY("invitation_id","municipality_id")
);
--> statement-breakpoint
CREATE TABLE "user_municipality_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"municipality_id" uuid NOT NULL,
	"granted_by_user_id" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_invitation_municipality" ADD CONSTRAINT "user_invitation_municipality_invitation_id_user_invitation_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."user_invitation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_invitation_municipality" ADD CONSTRAINT "user_invitation_municipality_municipality_id_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "public"."municipality"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_municipality_access" ADD CONSTRAINT "user_municipality_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_municipality_access" ADD CONSTRAINT "user_municipality_access_municipality_id_municipality_id_fk" FOREIGN KEY ("municipality_id") REFERENCES "public"."municipality"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_municipality_access" ADD CONSTRAINT "user_municipality_access_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_user_invitation_municipality_municipality" ON "user_invitation_municipality" USING btree ("municipality_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_municipality_access" ON "user_municipality_access" USING btree ("user_id","municipality_id");--> statement-breakpoint
CREATE INDEX "idx_user_municipality_access_user" ON "user_municipality_access" USING btree ("user_id");