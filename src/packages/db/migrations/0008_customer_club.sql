CREATE TABLE "club_campaigns" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "club_campaigns_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"segment" text NOT NULL,
	"text" text NOT NULL,
	"recipients" integer DEFAULT 0 NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_members" (
	"party_id" bigint PRIMARY KEY NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"birthday" text,
	"sms_opt_out" boolean DEFAULT false NOT NULL,
	"birthday_year" integer,
	"joined_by" bigint
);
--> statement-breakpoint
CREATE TABLE "club_points" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "club_points_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"party_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"points" integer NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"sale_id" bigint,
	"expires_on" date,
	"note" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_points_nonzero" CHECK ("club_points"."points" <> 0)
);
--> statement-breakpoint
CREATE TABLE "club_sms" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"provider" text DEFAULT 'none' NOT NULL,
	"api_key" text,
	"sender" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_sms_single" CHECK ("club_sms"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "club_members" ADD CONSTRAINT "club_members_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_points" ADD CONSTRAINT "club_points_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_points" ADD CONSTRAINT "club_points_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_campaigns_created_at_index" ON "club_campaigns" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "club_members_joined_at_index" ON "club_members" USING btree ("joined_at");--> statement-breakpoint
CREATE INDEX "club_points_party_id_created_at_index" ON "club_points" USING btree ("party_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "club_points_sale_id_kind_index" ON "club_points" USING btree ("sale_id","kind");--> statement-breakpoint
CREATE INDEX "club_points_expires_on_index" ON "club_points" USING btree ("expires_on");--> statement-breakpoint
CREATE TRIGGER club_points_append_only BEFORE UPDATE OR DELETE ON club_points
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
-- Stores made by an earlier version: their built-in roles get the permissions of 0.9.0. A fresh
-- database has no roles yet here; they are created with these permissions at bootstrap.
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || ARRAY['online.orders', 'online.manage', 'club.read', 'club.manage']))
  WHERE is_system AND code IN ('admin', 'manager');--> statement-breakpoint
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || ARRAY['online.orders']))
  WHERE is_system AND code = 'cashier';--> statement-breakpoint
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || ARRAY['club.read']))
  WHERE is_system AND code IN ('accountant', 'auditor');
