ALTER TABLE "categories" ADD COLUMN "system_key" text;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_system_key_key" UNIQUE("user_id","system_key");--> statement-breakpoint
-- Existing users: tag the default "Subscriptions" category.
UPDATE "categories" SET "system_key" = 'subscriptions'
WHERE "kind" = 'expense' AND "name" = 'Subscriptions' AND "parent_id" IS NULL;
