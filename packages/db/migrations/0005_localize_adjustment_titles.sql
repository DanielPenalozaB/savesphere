-- Balance adjustments are titled in the language the user had when they made them. Rename the
-- ones made in another language to the user's current one (English and Spanish only).
UPDATE "transactions" AS t
SET "description" = 'Ajuste de saldo'
FROM "user_settings" AS s
WHERE s."user_id" = t."user_id"
	AND s."locale" LIKE 'es%'
	AND t."kind" = 'adjustment'
	AND t."description" = 'Balance adjustment';
--> statement-breakpoint
UPDATE "transactions" AS t
SET "description" = 'Balance adjustment'
FROM "user_settings" AS s
WHERE s."user_id" = t."user_id"
	AND s."locale" LIKE 'en%'
	AND t."kind" = 'adjustment'
	AND t."description" = 'Ajuste de saldo';
