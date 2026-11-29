-- Existing users: tag the other starter categories so the web app can show them in the UI
-- language. Only top-level categories still named as seeded, and never a key the user already has.
UPDATE "categories" AS c SET "system_key" = d."key"
FROM (VALUES
	('expense', 'Housing', 'housing'),
	('expense', 'Food & Groceries', 'groceries'),
	('expense', 'Dining Out', 'dining_out'),
	('expense', 'Transport', 'transport'),
	('expense', 'Utilities', 'utilities'),
	('expense', 'Health', 'health'),
	('expense', 'Entertainment', 'entertainment'),
	('expense', 'Shopping', 'shopping'),
	('expense', 'Education', 'education'),
	('expense', 'Other', 'other'),
	('income', 'Salary', 'salary'),
	('income', 'Freelance', 'freelance'),
	('income', 'Investments', 'investments'),
	('income', 'Gifts', 'gifts'),
	('income', 'Other Income', 'other_income')
) AS d("kind", "name", "key")
WHERE c."kind" = d."kind"::"category_kind" AND c."name" = d."name" AND c."parent_id" IS NULL
	AND c."system_key" IS NULL
	AND NOT EXISTS (
		SELECT 1 FROM "categories" o WHERE o."user_id" = c."user_id" AND o."system_key" = d."key"
	);--> statement-breakpoint
-- Opening balances carry no text: the web app names them in the UI language.
UPDATE "transactions" SET "description" = NULL
WHERE "kind" = 'adjustment' AND "description" = 'Opening balance';
