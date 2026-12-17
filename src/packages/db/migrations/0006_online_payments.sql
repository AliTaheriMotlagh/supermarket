CREATE TABLE "online_payments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "online_payments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_uuid" text NOT NULL,
	"provider" text NOT NULL,
	"sandbox" boolean DEFAULT false NOT NULL,
	"register_id" bigint,
	"shift_id" bigint,
	"bank_account_id" bigint NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"authority" text,
	"pay_url" text,
	"ref_id" text,
	"card_pan" text,
	"message" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"checked_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"sale_id" bigint,
	CONSTRAINT "online_payments_clientUuid_unique" UNIQUE("client_uuid"),
	CONSTRAINT "online_payments_authority_unique" UNIQUE("authority"),
	CONSTRAINT "online_payments_saleId_unique" UNIQUE("sale_id"),
	CONSTRAINT "online_payments_amount" CHECK ("online_payments"."amount" > 0),
	CONSTRAINT "online_payments_paid" CHECK ("online_payments"."status" <> 'paid' or "online_payments"."ref_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_register_id_registers_id_fk" FOREIGN KEY ("register_id") REFERENCES "public"."registers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_bank_account_id_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_payments_shift_id_index" ON "online_payments" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "online_payments_status_index" ON "online_payments" USING btree ("status");