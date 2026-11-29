import { DEFAULT_CATEGORIES, type Category, type CategorySystemKey } from '@savesphere/contracts';
import type { Component } from 'svelte';
import type { SVGAttributes } from 'svelte/elements';
import IconMore from '~icons/material-symbols/more-horiz';
import IconAdd from '~icons/material-symbols/add-circle-outline';
import IconCar from '~icons/material-symbols/directions-car-outline';
import IconCart from '~icons/material-symbols/shopping-cart-outline';
import IconCategory from '~icons/material-symbols/category-outline';
import IconComputer from '~icons/material-symbols/computer-outline';
import IconEducation from '~icons/material-symbols/school-outline';
import IconGift from '~icons/material-symbols/redeem';
import IconHealth from '~icons/material-symbols/favorite-outline';
import IconHome from '~icons/material-symbols/home-outline';
import IconInvest from '~icons/material-symbols/trending-up';
import IconMovie from '~icons/material-symbols/movie-outline';
import IconRepeat from '~icons/material-symbols/autorenew';
import IconRestaurant from '~icons/material-symbols/restaurant';
import IconShopping from '~icons/material-symbols/shopping-bag-outline';
import IconUtilities from '~icons/material-symbols/bolt-outline';
import IconWork from '~icons/material-symbols/work-outline';
import { m } from '#lib/paraglide/messages.js';

type Icon = Component<SVGAttributes<SVGSVGElement>>;

/** Category icons are stored as Lucide-style names (from the seed); map them to Material Symbols. */
const ICONS: Record<string, Icon> = {
	house: IconHome,
	'shopping-cart': IconCart,
	utensils: IconRestaurant,
	car: IconCar,
	zap: IconUtilities,
	'heart-pulse': IconHealth,
	film: IconMovie,
	'shopping-bag': IconShopping,
	repeat: IconRepeat,
	'graduation-cap': IconEducation,
	'circle-ellipsis': IconMore,
	briefcase: IconWork,
	laptop: IconComputer,
	'trending-up': IconInvest,
	gift: IconGift,
	'circle-plus': IconAdd
};

export function categoryIcon(icon: string | null): Icon {
	return (icon && ICONS[icon]) || IconCategory;
}

/** Messages for the starter categories, by system key. */
const DEFAULT_LABELS: Record<CategorySystemKey, () => string> = {
	housing: m.category_housing,
	groceries: m.category_groceries,
	dining_out: m.category_dining_out,
	transport: m.category_transport,
	utilities: m.category_utilities,
	health: m.category_health,
	entertainment: m.category_entertainment,
	shopping: m.category_shopping,
	subscriptions: m.category_subscriptions,
	education: m.category_education,
	other: m.category_other,
	salary: m.category_salary,
	freelance: m.category_freelance,
	investments: m.category_investments,
	gifts: m.category_gifts,
	other_income: m.category_other_income
};

/** The English names the starter categories are created with. */
const SEEDED_NAMES = new Map<string, string>(
	[...DEFAULT_CATEGORIES.expense, ...DEFAULT_CATEGORIES.income].map((c) => [c.systemKey, c.name])
);

type Labelled = Pick<Category, 'name' | 'systemKey'>;

/**
 * A starter category in the UI language, while it keeps the name it was created with. Categories
 * the user created or renamed keep their own name.
 */
export function categoryLabel(category: Labelled): string {
	const key = category.systemKey;
	return key && SEEDED_NAMES.get(key) === category.name ? DEFAULT_LABELS[key]() : category.name;
}

/** Categories in the UI language's alphabetical order, with the catch-all "Other" ones last. */
export function sortCategories<T extends Labelled>(categories: T[], locale: string): T[] {
	const last = (c: T) => (c.systemKey === 'other' || c.systemKey === 'other_income' ? 1 : 0);
	return [...categories].sort(
		(a, b) => last(a) - last(b) || categoryLabel(a).localeCompare(categoryLabel(b), locale)
	);
}
