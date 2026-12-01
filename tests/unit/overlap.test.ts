import { describe, expect, it } from 'vitest';
import {
  PANTRY_BASICS, sharedFoods, sharesLine, sortByOverlap, weekFoods,
} from '@/lib/recipes/search/overlap';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { Meal, Person } from '@/lib/domain/types';
import { usesFoods } from '@/lib/use-up/match';

const opt = (o: Partial<RecipeOption> = {}): RecipeOption => ({
  source: 'sites', url: 'https://a.test/r', site: 'A', title: 'T', image: 'https://a.test/i.jpg',
  rating: null, ratingCount: null, likes: null, totalMinutes: null, servings: null, ingredients: [], structured: null, steps: [], ...o,
});

describe('sharedFoods', () => {
  it('matches singular and plural both ways', () => {
    expect(sharedFoods(opt({ ingredients: ['2 limes, juiced', '3 green onions'] }), ['lime', 'green onion'])).toEqual(['lime', 'green onion']);
    expect(sharedFoods(opt({ ingredients: ['1 lime', '1 green onion'] }), ['limes', 'green onions'])).toEqual(['limes', 'green onions']);
    expect(sharedFoods(opt({ ingredients: ['4 tomatoes', '2 cherries'] }), ['tomato', 'cherry'])).toEqual(['tomato', 'cherry']);
  });
  it('needs whole words, not fragments', () => {
    expect(sharedFoods(opt({ ingredients: ['1 cup oats'] }), ['oat', 'goat'])).toEqual(['oat']);
    expect(sharedFoods(opt({ ingredients: ['1 pea shoot'] }), ['pea', 'peach', 'pear'])).toEqual(['pea']);
  });
  it('uses the longest food name first so sour cream is not also cream', () => {
    const o = opt({ ingredients: ['1/2 cup sour cream'] });
    expect(sharedFoods(o, ['cream', 'sour cream'])).toEqual(['sour cream']);
    expect(sharedFoods(opt({ ingredients: ['1/2 cup sour cream', '1 cup heavy cream'] }), ['cream', 'sour cream'])).toEqual(['cream', 'sour cream']);
  });
  it('returns foods in list order and counts each food once', () => {
    const o = opt({ ingredients: ['cilantro', 'more cilantro', '1 lime'] });
    expect(sharedFoods(o, ['lime', 'rice', 'cilantro'])).toEqual(['lime', 'cilantro']);
  });
  it('ignores pantry basics even when they are on the week list', () => {
    const o = opt({ ingredients: ['salt', 'black pepper', '2 tbsp olive oil', 'water', '1 cup flour', '1 lime'] });
    expect(sharedFoods(o, [...PANTRY_BASICS, 'lime'])).toEqual(['lime']);
    expect(PANTRY_BASICS).toEqual(expect.arrayContaining([
      'salt', 'pepper', 'black pepper', 'water', 'oil', 'olive oil', 'vegetable oil', 'butter', 'sugar', 'flour',
      'baking soda', 'baking powder', 'garlic powder', 'onion powder',
    ]));
  });
  it('is empty with no ingredient data, never guessing from the title', () => {
    expect(sharedFoods(opt({ title: 'Lime cilantro rice' }), ['lime', 'cilantro'])).toEqual([]);
  });
  it('falls back to structured names when there are no ingredient lines', () => {
    const o = opt({ structured: [{ canonical: 'limes', amount: 1, unit: 'each', role: 'produce' }] });
    expect(sharedFoods(o, ['lime'])).toEqual(['lime']);
  });
});

describe('pantry basics by variant', () => {
  const week = (food: string) => weekFoods([{ meal: meal('m', [[food, 'pantry']]), servings: null }], [adult], []);
  it.each([
    'extra virgin olive oil', 'unsalted butter', 'kosher salt', 'sea salt', 'ground black pepper', 'white pepper',
    'all-purpose flour', 'brown sugar', 'cooking spray', 'cornstarch', 'pepper', 'cold water', 'warm water', 'hot water',
    'dark brown sugar', 'canola oil', 'granulated sugar',
  ])('%s is a basic', (food) => {
    expect(week(food)).toEqual([]);
    expect(sharedFoods(opt({ ingredients: [food] }), [food])).toEqual([]);
  });
  it.each([
    'bell pepper', 'red pepper flakes', 'garlic', 'sour cream', 'flour tortillas', 'sugar snap peas', 'water chestnuts',
    'peanut butter', 'almond butter', 'sesame oil', 'coconut oil', 'chili oil', 'butter beans', 'salt pork', 'hot pepper',
  ])('%s is not a basic', (food) => {
    expect(week(food)).toEqual([food]);
  });
});

describe('sharedFoods qualifiers', () => {
  it.each([
    ['onion', '3 green onions'],
    ['onion', '1 bunch green onion'],
    ['cheese', '4 oz cream cheese'],
    ['corn', '12 corn tortillas'],
    ['chicken', '2 cups chicken broth'],
    ['tomato', '2 tbsp tomato paste'],
    ['rice', '1 tbsp rice vinegar'],
    ['soy', '2 tbsp soy sauce'],
    ['lime', '1 tbsp lime juice'],
  ])('%s does not match "%s"', (food, line) => {
    expect(sharedFoods(opt({ ingredients: [line] }), [food])).toEqual([]);
  });
  it('still matches plain uses', () => {
    expect(sharedFoods(opt({ ingredients: ['1 lb boneless chicken breast'] }), ['chicken'])).toEqual(['chicken']);
    expect(sharedFoods(opt({ ingredients: ['1 yellow onion', '1 cup heavy cream'] }), ['onion', 'cream'])).toEqual(['onion', 'cream']);
    expect(sharedFoods(opt({ ingredients: ['3 green onions'] }), ['green onion'])).toEqual(['green onion']);
    expect(sharedFoods(opt({ ingredients: ['4 oz cream cheese'] }), ['cream cheese'])).toEqual(['cream cheese']);
  });
  it('only treats green as a qualifier for onions', () => {
    expect(sharedFoods(opt({ ingredients: ['1 green bell pepper'] }), ['bell pepper'])).toEqual(['bell pepper']);
    expect(sharedFoods(opt({ ingredients: ['1 head green cabbage'] }), ['cabbage'])).toEqual(['cabbage']);
    expect(sharedFoods(opt({ ingredients: ['3 scallions'] }), ['onion'])).toEqual([]);
  });
  it('matches leaves with leaf', () => {
    expect(sharedFoods(opt({ ingredients: ['2 bay leaves'] }), ['bay leaf'])).toEqual(['bay leaf']);
    expect(sharedFoods(opt({ ingredients: ['1 bay leaf'] }), ['bay leaves'])).toEqual(['bay leaves']);
  });
});

describe('sortByOverlap', () => {
  it('orders by overlap, then loved score, then original order', () => {
    const a = opt({ url: 'a', ingredients: ['1 lime'] });
    const b = opt({ url: 'b', ingredients: ['1 lime', 'cilantro'], rating: 3, ratingCount: 10 });
    const c = opt({ url: 'c', ingredients: ['1 lime'], rating: 4.7, ratingCount: 2000 });
    const d = opt({ url: 'd', ingredients: ['rice'] });
    const e = opt({ url: 'e', ingredients: ['rice'] });
    const out = sortByOverlap([a, d, c, b, e], ['lime', 'cilantro']);
    expect(out.map((x) => x.option.url)).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(out.map((x) => x.shared.length)).toEqual([2, 1, 1, 0, 0]);
  });
  it('with no foods keeps the order given', () => {
    const list = [opt({ url: 'x' }), opt({ url: 'y' })];
    expect(sortByOverlap(list, []).map((x) => x.option.url)).toEqual(['x', 'y']);
  });
});

describe('sortByOverlap with foods to use up', () => {
  const few = opt({ url: 'few', ingredients: ['1 lime', 'cilantro'] });
  const zuc = opt({ url: 'zuc', ingredients: ['2 zucchini, sliced', '1 lime'] });
  it('puts a recipe that uses up a food first, even when it shares fewer week foods', () => {
    const out = sortByOverlap([few, zuc], ['lime', 'cilantro'], ['zucchini']);
    expect(out.map((x) => x.option.url)).toEqual(['zuc', 'few']);
    expect(out[0].usesUp).toEqual(['zucchini']);
    expect(out[1].usesUp).toEqual([]);
  });
  it('keeps today\'s order for a recipe without the boost, but still says what it uses up', () => {
    const out = sortByOverlap([few, zuc], ['lime', 'cilantro'], ['zucchini'], (o) => o.url !== 'zuc');
    expect(out.map((x) => x.option.url)).toEqual(['few', 'zuc']);
    expect(out[1].usesUp).toEqual(['zucchini']);
  });
  it('without useUp gives exactly today\'s values and order, with usesUp empty', () => {
    const a = opt({ url: 'a', ingredients: ['1 lime'] });
    const b = opt({ url: 'b', ingredients: ['1 lime', 'cilantro'], rating: 3, ratingCount: 10 });
    const c = opt({ url: 'c', ingredients: ['1 lime'], rating: 4.7, ratingCount: 2000 });
    const d = opt({ url: 'd', ingredients: ['rice'] });
    const e = opt({ url: 'e', ingredients: ['rice'] });
    const out = sortByOverlap([a, d, c, b, e], ['lime', 'cilantro']);
    expect(out).toEqual([
      { option: b, shared: ['lime', 'cilantro'], usesUp: [] },
      { option: c, shared: ['lime'], usesUp: [] },
      { option: a, shared: ['lime'], usesUp: [] },
      { option: d, shared: [], usesUp: [] },
      { option: e, shared: [], usesUp: [] },
    ]);
  });
  it('finds chicken in "1 lb boneless chicken thighs"', () => {
    const o = opt({ ingredients: ['1 lb boneless chicken thighs'] });
    expect(sortByOverlap([o], [], ['chicken'])[0].usesUp).toEqual(['chicken']);
  });
  it('with the use-it-up matcher, never counts the spice as peppers', () => {
    const spice = opt({ url: 'spice', ingredients: ['1 tsp ground black pepper', '1 lb chicken'] });
    const fresh = opt({ url: 'fresh', ingredients: ['2 red peppers, sliced'] });
    const out = sortByOverlap([spice, fresh], [], ['peppers'], undefined, usesFoods);
    expect(out.map((x) => [x.option.url, x.usesUp])).toEqual([['fresh', ['peppers']], ['spice', []]]);
  });
});

describe('sharesLine', () => {
  it('is null when nothing is shared', () => expect(sharesLine([])).toBeNull());
  it('uses the singular for one', () => expect(sharesLine(['cilantro'])).toBe('Shares 1 with this week: cilantro'));
  it('lists up to three', () => {
    expect(sharesLine(['cilantro', 'limes', 'sour cream'])).toBe('Shares 3 with this week: cilantro, limes, sour cream');
  });
  it('adds an ellipsis after three', () => {
    expect(sharesLine(['cilantro', 'limes', 'sour cream', 'rice'])).toBe('Shares 4 with this week: cilantro, limes, sour cream…');
  });
});

const meal = (id: string, ings: [string, Meal['ingredients'][number]['role']][]): Meal => ({
  id, name: id, baseServings: 4, vegSwap: null, everyoneVegetarian: false, isFavorite: false,
  ingredients: ings.map(([canonical, role]) => ({ canonical, amount: 1, unit: 'each', role })),
});
const adult: Person = { id: 'p', name: 'A', age: 35, diet: 'none', appetite: 1, dislikes: [] };

describe('weekFoods', () => {
  it('lists the foods of the given meals, minus always-have, distinct and without pantry basics', () => {
    const entries = [
      { meal: meal('tacos', [['Limes', 'produce'], ['cilantro', 'produce'], ['salt', 'pantry']]), servings: null },
      { meal: meal('rice', [['limes', 'produce'], ['rice', 'pantry'], ['soy sauce', 'pantry']]), servings: null },
    ];
    const foods = weekFoods(entries, [adult], ['soy sauce']);
    expect(foods.sort()).toEqual(['cilantro', 'limes', 'rice']);
  });
  it('is empty with no meals', () => expect(weekFoods([], [adult], [])).toEqual([]));
});
