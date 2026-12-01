CREATE TABLE "transaction_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"label" text NOT NULL,
	"quantity" integer,
	"amount_minor" bigint NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "transaction_items_amount_check" CHECK ("transaction_items"."amount_minor" > 0),
	CONSTRAINT "transaction_items_quantity_check" CHECK ("transaction_items"."quantity" IS NULL OR "transaction_items"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_transaction_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transaction_items_transaction_idx" ON "transaction_items" USING btree ("transaction_id");