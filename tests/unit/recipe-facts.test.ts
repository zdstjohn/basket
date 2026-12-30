import { describe, expect, it } from 'vitest';
import { buildShoppingList } from '@/lib/domain/list';
import { matchFood } from '@/lib/domain/families';
import { storeFoodName } from '@/lib/domain/food-match';
import { hiddenIn, potWords } from '@/lib/domain/hidden-meat';
import { cookMethod, offersChoice } from '@/lib/domain/method';
import { packagesExact, POUND } from '@/lib/domain/packages';
import { findPrep } from '@/lib/domain/prep';
import type { IngredientLine, Meal } from '@/lib/domain/types';
import { quantityOrCount } from '@/lib/domain/units';
import { cookLines, notesFor } from '@/lib/cook/lines';
import { familyOfFive } from '@/lib/fixtures/household';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';
import { withWaiting } from '@/lib/recipes/step-times';
import { dayNote, mealTag } from '@/lib/week/note';

const line = (canonical: string, amount: number, unit: string, role: IngredientLine['role'] = 'pantry'): IngredientLine => ({ canonical, amount, unit, role });
const meal = (ingredients: IngredientLine[], more: Partial<Meal> = {}): Meal => ({
  id: 'm', name: 'Dinner', baseServings: 4, ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: false, ...more,
});
const URL = 'https://example.com/r';

describe('meat and fish a recipe does not call meat or fish', () => {
  it.each([
    ['low-sodium chicken broth', 'vegetable broth'], ['beef stock', 'vegetable broth'], ['chicken bouillon cubes', 'vegetable broth'],
    ['worcestershire sauce', 'vegan Worcestershire'], ['fish sauce', 'soy sauce'], ['anchovies', 'capers'], ['lard', 'vegetable shortening'],
    ['cream of chicken soup', 'cream of mushroom soup'], ['unflavored gelatin', 'agar'],
  ])('%s', (food, use) => expect(hiddenIn(food)?.use).toBe(use));

  it.each(['vegetable broth', 'broth', 'chicken or vegetable stock', 'no-chicken broth', 'vegan worcestershire sauce', 'vegetable stock', 'tomato sauce', 'chickpeas', 'stock pot', 'pizza base'])(
    'leaves %s alone', (food) => expect(hiddenIn(food)).toBeNull());

  const risotto = meal([line('arborio rice', 1.5, 'cup'), line('chicken broth', 4, 'cup')]);
  it('never calls a dinner with chicken broth vegetarian', () => {
    expect(mealTag(risotto, URL)).toBeNull();
    expect(dayNote(risotto, familyOfFive, null, URL)).toBe('Mom: use vegetable broth');
    expect(dayNote(risotto, familyOfFive.filter((p) => p.diet === 'none'), null, URL)).toBe('Everyone eats this');
  });
  it('says it beside the swap when there is meat too', () => {
    const roast = meal([line('chuck roast', 4, 'lb', 'meat'), line('beef stock', 2, 'cup'), line('worcestershire sauce', 2, 'tbsp')], {
      vegSwap: { canonical: 'brown lentils', amountPerServing: 0.25, unit: 'cup', role: 'veg_protein' },
    });
    expect(dayNote(roast, familyOfFive, null, URL)).toBe('Mom: brown lentils instead · use vegetable broth and vegan Worcestershire');
  });
  it('is quiet once that person has their own change on it', () => {
    const mom = familyOfFive.find((p) => p.diet === 'vegetarian')!;
    const m = { ...risotto, personChanges: [{ personId: mom.id, food: 'chicken broth', action: 'leave_out' as const }] };
    expect(dayNote(m, familyOfFive, null, URL)).not.toContain('use vegetable broth');
  });
  it('lets a pescatarian have the fish kind', () => {
    const p = familyOfFive.map((x) => ({ ...x, diet: 'pescatarian' as const }));
    expect(dayNote(meal([line('noodles', 1, 'lb'), line('fish sauce', 2, 'tbsp')]), p, null, URL)).toBe('Everyone eats this');
  });
  it('says so on the step that uses it, and on no other', () => {
    const steps = ['Toast the rice.', 'Add the broth and stir.'];
    const lines = cookLines(risotto, familyOfFive, null);
    expect(notesFor({ steps, index: 0 }, risotto, familyOfFive, lines)).toEqual([]);
    expect(notesFor({ steps, index: 1 }, risotto, familyOfFive, lines)).toEqual([{ tone: 'change', who: 'Mom', text: 'use vegetable broth' }]);
    expect(notesFor(null, risotto, familyOfFive, lines)).toHaveLength(1);
  });
  it('joins', () => {
    expect(potWords([])).toBeNull();
    expect(potWords(['a', 'b', 'c'])).toBe('use a, b and c');
  });
});

describe('time the page leaves out', () => {
  it.each([
    ['a dough that rises', 50, ['Knead 3 minutes. Let the dough rise in a warm place until doubled, about 45 minutes.', 'Bake until browned, 25 to 30 minutes.'], 95],
    ['slow cooker wings', 14, ['Place in the slow cooker on low for 4 hours.', 'After 4hours, remove carefully.', 'Broil for 4-6 minutes.'], 254],
    ['a total that already counts it', 90, ['Let rise 45 minutes.', 'Bake 25 minutes.'], 90],
    ['steps that overlap, with no long wait', 30, ['Simmer the rice 20 minutes.', 'Fry the chicken 15 minutes.'], 30],
    ['a choice of ways', 55, ['Microwave 7 to 10 minutes, or slow cooker low 6 to 8 hours or oven 425F about 45 minutes.', 'Simmer 15 minutes.'], 55],
    ['a marinade, which has its own reminder', 30, ['Marinate for 8 hours.', 'Grill 10 minutes.'], 30],
    ['keeping times', 20, ['Cook 10 minutes. Leftovers keep 4 hours at a picnic.'], 20],
  ])('%s', (_, total, steps, want) => expect(withWaiting(total, steps)).toBe(want));
  it('has nothing to correct with no total', () => expect(withWaiting(null, ['Bake 4 hours.'])).toBeNull());
});

describe('servings', () => {
  const page = (recipeYield: unknown) =>
    extractRecipeJsonLd(`<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'X', recipeYield, recipeIngredient: ['1 egg'] })}</script>`)?.servings;
  it.each([
    ['2 pizzas (3 servings each)', 6], ['1 loaf (16 slices)', 16], ['2 pizzas', null], ['One 9-inch pie', null], ['4 servings', 4], ['4-6 servings', 4],
    ['Serves 6', 6], ['8', 8], [6, 6], [['12', '12 pieces'], 12], ['1 pan (8 servings)', 8], ['6 burgers', 6], ['4 to 6 people', 4], ['3 pizza burgers', 3],
  ])('%j', (y, want) => expect(page(y)).toBe(want));
});

describe('how it is cooked', () => {
  it('reads a meat thermometer as the meat, not the oven', () => {
    expect(cookMethod('Turkey burgers', ['Cook in a skillet until it reads 165°F.'])).toBe('stovetop');
    expect(cookMethod('Turkey burgers', ['Cook at 425 degrees until it reads 165°F.'])).toBe('oven');
  });
  it('takes no way out of a list of ways', () => {
    const either = 'Cook the potatoes in the microwave 7 to 10 minutes, or slow cooker low 6 to 8 hours or oven 425F about 45 minutes.';
    expect(offersChoice(either)).toBe(true);
    expect(offersChoice('Place the skillet into the oven and bake for 15 minutes, or until done.')).toBe(false);
    expect(findPrep({ name: 'Baked sweet potatoes', steps: [either], ingredients: [], method: 'oven', totalMinutes: 55 })).toEqual([]);
    expect(cookMethod('Chicken salad', ['Corn (choose one method): raw, or grilled at 400°F.', 'Toss.'])).toBeNull();
  });
  it('adds high and then low', () => {
    const at = (steps: string[]) => findPrep({ name: 'Chicken', steps, ingredients: [], method: 'slow_cooker', totalMinutes: null })[0].hours;
    expect(at(['Cook on high for 1 hour, then turn to low and cook 5 to 6 hours more.'])).toBe(7);
    expect(at(['Cook on high for 4 hours or on low for 8 hours.'])).toBe(8);
  });
});

describe('what gets bought', () => {
  const pounds = (food: string, amount: number, unit: string) => packagesExact(food, [quantityOrCount(amount, unit)], POUND);
  it('buys dry rice for cooked rice', () => {
    expect(storeFoodName('cooked white rice')).toBe('white rice');
    expect(storeFoodName('cooked chicken')).toBe('cooked chicken');
    expect(pounds('cooked white rice', 4, 'cups')).toBeCloseTo(0.56, 1);
  });
  it('knows a cup of vegetables is not a cup of water', () => {
    expect(pounds('green beans', 2, 'cups')).toBeCloseTo(0.47, 1);
    expect(pounds('mushrooms', 2, 'cups')).toBeLessThan(0.4);
    expect(pounds('cream of mushroom soup', 1, 'cup')).toBeCloseTo(0.52, 1);
  });
  it('weighs slices of ham', () => expect(pounds('ham', 4, 'slices')).toBeCloseTo(0.25, 1));
  it('never lists tap water', () => {
    const items = buildShoppingList({
      scaled: ['water', 'warm water', 'coconut water'].map((canonical) => ({ canonical, qty: quantityOrCount(1, 'cup'), role: 'pantry' as const, sources: ['Pizza'] })),
      staples: [], alwaysHave: [], haveIt: new Set(), outsideBudget: new Set(), storeFor: () => 'fred_meyer', estimateFor: () => null,
    });
    expect(items.map((i) => i.canonical)).toEqual(['coconut water']);
  });
});

describe('allergens', () => {
  it('knows imitation crab has wheat and egg, and oats are milled with wheat', () => {
    expect(matchFood('wheat', 'imitation crab', { wide: true })?.often).toBe(true);
    expect(matchFood('eggs', 'imitation crab', { wide: true })?.often).toBe(true);
    expect(matchFood('gluten', 'rolled oats', { wide: true })?.often).toBe(true);
    expect(matchFood('wheat', 'rolled oats', { wide: true })).toBeNull();
  });
});
