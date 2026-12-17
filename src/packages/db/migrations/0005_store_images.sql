CREATE TABLE "store_images" (
	"kind" text PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"data" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_images_mime" CHECK ("store_images"."mime" in ('image/png', 'image/jpeg', 'image/webp'))
);
