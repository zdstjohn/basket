// The built-in picks: data only. Amounts are per adult for breakfasts and per lunchbox for the rest.
// Units: ounces for anything sold by weight; cups or tablespoons only for foods with a density in density.ts;
// "each" only for foods with an item weight there. Never "slice": the package maths counts it as nothing.
import type { Pick, PickFood, PickKind } from './basics';
import type { Role } from './types';

const f = (canonical: string, amount: number, unit: string, role: Role): PickFood => ({ canonical, amount, unit, role });
const pick = (key: string, name: string, kind: PickKind, foods: PickFood[], short?: string): Pick =>
  short === undefined ? { key, name, kind, foods } : { key, name, short, kind, foods };

export const BREAKFASTS: readonly Pick[] = [
  pick('b:oatmeal', 'Oatmeal with berries', 'main', [f('rolled oats', 0.5, 'cup', 'pantry'), f('blueberries', 0.5, 'cup', 'produce'), f('milk', 0.5, 'cup', 'dairy')], 'oatmeal'),
  pick('b:eggs', 'Eggs, toast and bacon', 'main', [f('eggs', 2, 'each', 'dairy'), f('sandwich bread', 2, 'oz', 'bakery'), f('bacon', 1.5, 'oz', 'meat')], 'eggs'),
  pick('b:cereal', 'Cereal and milk', 'main', [f('cereal', 1.5, 'oz', 'pantry'), f('milk', 1, 'cup', 'dairy')], 'cereal'),
  pick('b:yogurt', 'Yogurt and granola', 'main', [f('yogurt', 6, 'oz', 'dairy'), f('granola', 1, 'oz', 'pantry')], 'yogurt'),
  pick('b:bagels', 'Bagels and cream cheese', 'main', [f('bagels', 1, 'each', 'bakery'), f('cream cheese', 1, 'oz', 'dairy')], 'bagels'),
  pick('b:waffles', 'Frozen waffles', 'main', [f('frozen waffles', 2, 'each', 'frozen'), f('maple syrup', 2, 'tbsp', 'pantry')], 'waffles'),
  pick('b:smoothies', 'Smoothies', 'main', [f('frozen mixed berries', 5, 'oz', 'frozen'), f('bananas', 1, 'each', 'produce'), f('yogurt', 4, 'oz', 'dairy')], 'smoothies'),
  pick('b:pb-toast', 'Peanut butter toast', 'main', [f('sandwich bread', 2, 'oz', 'bakery'), f('peanut butter', 2, 'tbsp', 'pantry')], 'peanut butter toast'),
];

export const LUNCH_MAINS: readonly Pick[] = [
  pick('m:turkey-sandwich', 'Turkey sandwich', 'main', [f('sandwich bread', 2, 'oz', 'bakery'), f('sliced turkey', 2, 'oz', 'meat'), f('cheddar cheese', 0.75, 'oz', 'dairy')]),
  pick('m:quesadilla', 'Cheese quesadilla', 'main', [f('flour tortillas', 1, 'each', 'bakery'), f('shredded cheese', 1, 'oz', 'dairy')]),
  pick('m:pbj', 'PB&J', 'main', [f('sandwich bread', 2, 'oz', 'bakery'), f('peanut butter', 2, 'tbsp', 'pantry'), f('strawberry jam', 0.5, 'oz', 'pantry')]),
  pick('m:hummus-pita', 'Hummus and pita', 'main', [f('hummus', 2, 'oz', 'dairy'), f('pita bread', 1, 'each', 'bakery')]),
  pick('m:bagel', 'Bagel and cream cheese', 'main', [f('bagels', 1, 'each', 'bakery'), f('cream cheese', 1, 'oz', 'dairy')]),
  pick('m:pasta-salad', 'Pasta salad', 'main', [f('pasta', 2, 'oz', 'pantry'), f('cherry tomatoes', 2, 'oz', 'produce'), f('italian dressing', 0.5, 'oz', 'pantry')]),
  pick('m:leftovers', 'Dinner leftovers', 'main', []),
];

export const LUNCH_SIDES: readonly Pick[] = [
  pick('s:apple', 'Apple', 'side', [f('apples', 1, 'each', 'produce')]),
  pick('s:banana', 'Banana', 'side', [f('bananas', 1, 'each', 'produce')]),
  pick('s:grapes', 'Grapes', 'side', [f('grapes', 3, 'oz', 'produce')]),
  pick('s:baby-carrots', 'Baby carrots', 'side', [f('baby carrots', 3, 'oz', 'produce')]),
  pick('s:cucumber', 'Cucumber slices', 'side', [f('cucumbers', 0.25, 'each', 'produce')]),
  pick('s:yogurt', 'Yogurt', 'side', [f('yogurt', 4, 'oz', 'dairy')]),
  pick('s:cheese-stick', 'Cheese stick', 'side', [f('string cheese', 1, 'each', 'dairy')]),
  pick('s:boiled-egg', 'Hard-boiled egg', 'side', [f('eggs', 1, 'each', 'dairy')]),
];

export const LUNCH_SNACKS: readonly Pick[] = [
  pick('k:granola-bar', 'Granola bar', 'snack', [f('granola bars', 1, 'each', 'pantry')]),
  pick('k:pretzels', 'Pretzels', 'snack', [f('pretzels', 1, 'oz', 'pantry')]),
  pick('k:popcorn', 'Popcorn', 'snack', [f('popcorn', 0.5, 'oz', 'pantry')]),
  pick('k:crackers', 'Crackers', 'snack', [f('crackers', 1, 'oz', 'pantry')]),
  pick('k:trail-mix', 'Trail mix', 'snack', [f('trail mix', 1, 'oz', 'pantry')]),
  pick('k:fruit-leather', 'Fruit leather', 'snack', [f('fruit leather', 1, 'each', 'pantry')]),
];
