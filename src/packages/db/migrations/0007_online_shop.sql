CREATE TABLE "online_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"status" text NOT NULL,
	"order" jsonb NOT NULL,
	"placed_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sale_id" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_orders_saleId_unique" UNIQUE("sale_id")
);
--> statement-breakpoint
CREATE TABLE "online_products" (
	"product_id" bigint PRIMARY KEY NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"description" text,
	"photo" text,
	"photo_mime" text,
	"photo_hash" text,
	"photo_sent" boolean DEFAULT false NOT NULL,
	"sent_hash" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_shop" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"market_url" text,
	"store_key" text,
	"store_url" text,
	"config" jsonb NOT NULL,
	"cover" text,
	"cover_mime" text,
	"cursor" bigint DEFAULT 0 NOT NULL,
	"profile_hash" text,
	"coupons_hash" text,
	"party_id" bigint,
	"connected_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_shop_single" CHECK ("online_shop"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "shared_receipts" (
	"sale_id" bigint PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"url" text NOT NULL,
	"sent_to" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_receipts_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_products" ADD CONSTRAINT "online_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_shop" ADD CONSTRAINT "online_shop_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_receipts" ADD CONSTRAINT "shared_receipts_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_orders_status_index" ON "online_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "online_orders_placed_at_index" ON "online_orders" USING btree ("placed_at");--> statement-breakpoint
CREATE INDEX "online_products_published_index" ON "online_products" USING btree ("published");--> statement-breakpoint
-- The built-in roles of an existing store gain the online shop's permissions, as new stores get them.
UPDATE "roles" SET "permissions" = array_cat("permissions", ARRAY['online.orders', 'online.manage'])
  WHERE "code" IN ('admin', 'manager') AND NOT ('online.manage' = ANY("permissions"));--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_append("permissions", 'online.orders')
  WHERE "code" = 'cashier' AND NOT ('online.orders' = ANY("permissions"));
