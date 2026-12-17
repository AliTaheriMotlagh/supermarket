CREATE TABLE "receipts" (
	"token" text PRIMARY KEY NOT NULL,
	"store_id" bigint NOT NULL,
	"doc" jsonb NOT NULL,
	"sms_to" text,
	"sms_at" timestamp with time zone,
	"views" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "receipts_store_id_sms_at_index" ON "receipts" USING btree ("store_id","sms_at");--> statement-breakpoint
CREATE INDEX "receipts_created_at_index" ON "receipts" USING btree ("created_at");