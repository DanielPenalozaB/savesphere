CREATE TABLE "budget_transfers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"budget_id" uuid NOT NULL,
	"from_category_id" uuid NOT NULL,
	"to_category_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"month" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_transfers_amount_check" CHECK ("budget_transfers"."amount_minor" > 0),
	CONSTRAINT "budget_transfers_distinct_check" CHECK ("budget_transfers"."from_category_id" <> "budget_transfers"."to_category_id"),
	CONSTRAINT "budget_transfers_month_check" CHECK ("budget_transfers"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
ALTER TABLE "budget_transfers" ADD CONSTRAINT "budget_transfers_budget_fk" FOREIGN KEY ("user_id","budget_id") REFERENCES "public"."budgets"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transfers" ADD CONSTRAINT "budget_transfers_from_fk" FOREIGN KEY ("user_id","from_category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_transfers" ADD CONSTRAINT "budget_transfers_to_fk" FOREIGN KEY ("user_id","to_category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_transfers_budget_month_idx" ON "budget_transfers" USING btree ("budget_id","month");