CREATE TYPE "public"."occurrence_status" AS ENUM('posted', 'skipped');--> statement-breakpoint
CREATE TABLE "recurring_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"recurring_rule_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"status" "occurrence_status" NOT NULL,
	"transaction_id" uuid,
	"automatic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_occurrences_rule_due_key" UNIQUE("user_id","recurring_rule_id","due_on"),
	CONSTRAINT "recurring_occurrences_shape_check" CHECK (("recurring_occurrences"."status" = 'posted') = ("recurring_occurrences"."transaction_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "recurring_rules" ALTER COLUMN "auto_post" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD COLUMN "auto_post_from" date;--> statement-breakpoint
ALTER TABLE "recurring_occurrences" ADD CONSTRAINT "recurring_occurrences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_occurrences" ADD CONSTRAINT "recurring_occurrences_rule_fk" FOREIGN KEY ("user_id","recurring_rule_id") REFERENCES "public"."recurring_rules"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_occurrences" ADD CONSTRAINT "recurring_occurrences_transaction_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Automatic recording starts the day it is turned on; rules without that day stay manual.
UPDATE "recurring_rules" SET "auto_post" = false WHERE "auto_post_from" IS NULL;
