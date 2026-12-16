CREATE TABLE "card_transactions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "card_transactions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_uuid" text NOT NULL,
	"register_id" bigint NOT NULL,
	"shift_id" bigint,
	"amount" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"rrn" text,
	"trace" text,
	"masked_pan" text,
	"terminal_id" text,
	"message" text,
	"created_by" bigint NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_transactions_clientUuid_unique" UNIQUE("client_uuid")
);
--> statement-breakpoint
CREATE TABLE "tax_invoices" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tax_invoices_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"sale_id" bigint NOT NULL,
	"subject" smallint NOT NULL,
	"invoice_type" smallint NOT NULL,
	"serial" bigint NOT NULL,
	"taxid" text NOT NULL,
	"irtaxid" text,
	"indatim" bigint NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"uid" text NOT NULL,
	"reference_number" text,
	"payload" text,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	CONSTRAINT "tax_invoices_serial_unique" UNIQUE("serial"),
	CONSTRAINT "tax_invoices_taxid_unique" UNIQUE("taxid"),
	CONSTRAINT "tax_invoices_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
ALTER TABLE "registers" ADD COLUMN "card_reader" jsonb;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "tax_code" text;--> statement-breakpoint
ALTER TABLE "card_transactions" ADD CONSTRAINT "card_transactions_register_id_registers_id_fk" FOREIGN KEY ("register_id") REFERENCES "public"."registers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_transactions" ADD CONSTRAINT "card_transactions_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_transactions" ADD CONSTRAINT "card_transactions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_transactions_shift_id_index" ON "card_transactions" USING btree ("shift_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tax_invoices_sale_id_index" ON "tax_invoices" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "tax_invoices_status_index" ON "tax_invoices" USING btree ("status");