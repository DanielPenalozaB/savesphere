CREATE TABLE "debt_plan_items" (
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"start_minor" bigint NOT NULL,
	"started_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "debt_plan_items_pk" PRIMARY KEY("user_id","account_id"),
	CONSTRAINT "debt_plan_items_start_check" CHECK ("debt_plan_items"."start_minor" > 0),
	CONSTRAINT "debt_plan_items_position_check" CHECK ("debt_plan_items"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "debt_plan_items" ADD CONSTRAINT "debt_plan_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debt_plan_items" ADD CONSTRAINT "debt_plan_items_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;