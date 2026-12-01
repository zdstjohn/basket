// Plan my week's nine dinners. Task 12 seeds the same meals; the last two are there because the Kroger fake
// prices chicken thighs, black beans, eggs and milk.
import type { CookMethod, IngredientLine, Meal, Role, VegSwap } from '@/lib/domain/types';

const line = (canonical: string, amount: number, unit: string, role: Role): IngredientLine => ({ canonical, amount, unit, role });

const meal = (id: string, name: string, ingredients: IngredientLine[], vegSwap: VegSwap | null = null): Meal => ({
  id,
  name,
  baseServings: 4,
  ingredients,
  vegSwap,
  everyoneVegetarian: false,
  isFavorite: true,
});

export const falafel = meal('falafel', 'Falafel pitas', [
  line('chickpeas', 2, 'can', 'veg_protein'),
  line('cucumber', 1, 'each', 'produce'),
  line('pita', 4, 'each', 'bakery'),
]);

export const jambalaya = meal('jambalaya', 'Chicken sausage jambalaya', [
  line('chicken thighs', 1, 'lb', 'meat'),
  line('andouille sausage', 12, 'oz', 'meat'),
  line('bell pepper', 1, 'each', 'produce'),
  line('celery', 2, 'stalk', 'produce'),
  line('rice', 1.5, 'cup', 'pantry'),
], { canonical: 'kidney beans', amountPerServing: 0.25, unit: 'can', role: 'veg_protein' });

export const pilaf = meal('pilaf', 'Broccolini quinoa pilaf', [
  line('broccolini', 2, 'bunch', 'produce'),
  line('quinoa', 1, 'cup', 'pantry'),
]);

export const soup = meal('soup', 'Tuscan white bean soup', [
  line('white beans', 2, 'can', 'veg_protein'),
  line('kale', 1, 'bunch', 'produce'),
  line('chicken broth', 4, 'cup', 'pantry'),
]);

export const ratatouille = meal('ratatouille', 'Ratatouille with brie', [
  line('eggplant', 1, 'each', 'produce'),
  line('zucchini', 2, 'each', 'produce'),
  line('bell pepper', 1, 'each', 'produce'),
  line('celery', 1, 'stalk', 'produce'),
  line('brie', 8, 'oz', 'dairy'),
  line('olive oil', 2, 'tbsp', 'pantry'),
]);

export const chili = meal('chili', 'Slow cooker three-bean chili', [
  line('kidney beans', 1, 'can', 'veg_protein'),
  line('black beans', 1, 'can', 'veg_protein'),
  line('pinto beans', 1, 'can', 'veg_protein'),
  line('yellow onion', 1, 'each', 'produce'),
  line('crushed tomatoes', 28, 'oz', 'pantry'),
]);

export const almondCurry = meal('almond-curry', 'Almond curry', [
  line('almonds', 0.5, 'cup', 'pantry'),
  line('cauliflower', 1, 'each', 'produce'),
  line('coconut milk', 1, 'can', 'pantry'),
]);

export const chickenBake = meal('chicken-bake', 'Chicken thigh bake', [
  line('boneless chicken thighs', 3, 'lb', 'meat'),
], { canonical: 'black beans', amountPerServing: 0.25, unit: 'can', role: 'veg_protein' });

export const eggScramble = meal('egg-scramble', 'Egg scramble', [
  line('eggs', 8, 'each', 'dairy'),
  line('milk', 1, 'cup', 'dairy'),
]);

export const PLAN_MEALS: readonly Meal[] = [
  falafel, jambalaya, pilaf, soup, ratatouille, chili, almondCurry, chickenBake, eggScramble,
];

/** Time and method by meal id; a meal the brief gives no time or method for has neither. */
export const PLAN_FACTS: Record<string, { minutes: number | null; method: CookMethod | null }> = {
  falafel: { minutes: null, method: null },
  jambalaya: { minutes: null, method: null },
  pilaf: { minutes: 25, method: null },
  soup: { minutes: 40, method: null },
  ratatouille: { minutes: null, method: null },
  chili: { minutes: 360, method: 'slow_cooker' },
  'almond-curry': { minutes: null, method: null },
  'chicken-bake': { minutes: null, method: null },
  'egg-scramble': { minutes: null, method: null },
};
