import type { CookMethod, IngredientLine } from '@/lib/domain/types';

/** A dinner has this many sides at most: more than four dishes is more than one cook. */
export const MAX_SIDES = 3;

/** A side on a night, as the app uses it. A WeekMeal row's id is `nightId`. */
export interface Side {
  id: string;
  nightId: string;
  mealId: string;
}

/** A night's sides, oldest first. The night's own dinner is never also its side. */
export function sidesFor(sides: Side[], night: { id: string; meal_id: string }): Side[] {
  return sides.filter((s) => s.nightId === night.id && s.mealId !== night.meal_id);
}

export interface QuickSide {
  key: string;
  name: string;
  minutes: number;
  /** What the row says after its time. */
  note: string | null;
  method: CookMethod;
  servings: number;
  ingredients: IngredientLine[];
  steps: string[];
}

/** Sides everyone knows, ready to add without a search. No AI and no recipe site. */
export const QUICK_SIDES: QuickSide[] = [
  {
    key: 'garlic-bread',
    name: 'Garlic bread',
    minutes: 15,
    note: null,
    method: 'oven',
    servings: 4,
    ingredients: [
      { canonical: 'french bread', amount: 1, unit: 'each', role: 'bakery' },
      { canonical: 'butter', amount: 4, unit: 'tbsp', role: 'dairy' },
      { canonical: 'garlic cloves', amount: 3, unit: 'each', role: 'produce' },
      { canonical: 'parsley', amount: 2, unit: 'tbsp', role: 'produce' },
    ],
    steps: ['Mix the soft butter with the chopped garlic, the parsley and a pinch of salt. Cut the bread in half lengthwise and spread it on.', 'Bake 10 minutes at 375°F, until the edges brown.'],
  },
  {
    key: 'green-salad',
    name: 'Green salad',
    minutes: 10,
    note: 'no cooking',
    method: 'no_cook',
    servings: 4,
    ingredients: [
      { canonical: 'romaine lettuce', amount: 1, unit: 'each', role: 'produce' },
      { canonical: 'cucumbers', amount: 1, unit: 'each', role: 'produce' },
      { canonical: 'cherry tomatoes', amount: 8, unit: 'oz', role: 'produce' },
      { canonical: 'olive oil', amount: 3, unit: 'tbsp', role: 'pantry' },
      { canonical: 'lemons', amount: 1, unit: 'each', role: 'produce' },
    ],
    steps: ['Wash and dry the lettuce and tear it into a bowl. Slice the cucumber, halve the tomatoes and add them.', 'Dress with the olive oil, the lemon juice and a pinch of salt, and toss.'],
  },
  {
    key: 'steamed-rice',
    name: 'Steamed rice',
    minutes: 25,
    note: null,
    method: 'stovetop',
    servings: 4,
    ingredients: [{ canonical: 'long grain white rice', amount: 1.5, unit: 'cup', role: 'pantry' }],
    steps: ['Rinse the rice, then bring it to a boil with 2¼ cups of water and a pinch of salt.', 'Cover and simmer on low for 15 minutes. Let it stand 5 minutes with the lid on, then fluff it.'],
  },
];

/** "garlic bread", "garlic bread and steamed rice", "a, b and c". */
export function andList(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "with broccolini quinoa pilaf and garlic bread": names lose their capital unless it is more than a sentence's (BBQ). */
export function withSides(names: string[]): string {
  return names.length === 0 ? '' : `with ${andList(names.map(midSentence))}`;
}

/** A dish's name inside a sentence. */
export function midSentence(name: string): string {
  return /^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}
