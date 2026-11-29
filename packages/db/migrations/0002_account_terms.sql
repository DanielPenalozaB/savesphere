CREATE TYPE "public"."charge_kind" AS ENUM('fee', 'insurance', 'other');--> statement-breakpoint
CREATE TABLE "account_charges" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" charge_kind NOT NULL,
	"monthly_minor" bigint NOT NULL,
	"mandatory" boolean DEFAULT false NOT NULL,
	"cancelled_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_charges_amount_check" CHECK ("account_charges"."monthly_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "account_terms" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"institution" text,
	"annual_rate_ppm" integer,
	"credit_limit_minor" bigint,
	"cutoff_day" smallint,
	"payment_due_day" smallint,
	"minimum_payment_minor" bigint,
	"original_principal_minor" bigint,
	"term_months" smallint,
	"disbursed_on" date,
	"allows_prepayment" boolean,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_terms_rate_check" CHECK ("account_terms"."annual_rate_ppm" >= 0),
	CONSTRAINT "account_terms_cutoff_day_check" CHECK ("account_terms"."cutoff_day" BETWEEN 1 AND 31),
	CONSTRAINT "account_terms_payment_day_check" CHECK ("account_terms"."payment_due_day" BETWEEN 1 AND 31),
	CONSTRAINT "account_terms_amounts_check" CHECK ("account_terms"."credit_limit_minor" > 0 AND "account_terms"."minimum_payment_minor" > 0 AND "account_terms"."original_principal_minor" > 0),
	CONSTRAINT "account_terms_term_check" CHECK ("account_terms"."term_months" > 0)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "gmf_exempt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "account_charges" ADD CONSTRAINT "account_charges_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_terms" ADD CONSTRAINT "account_terms_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_charges_account_idx" ON "account_charges" USING btree ("account_id");