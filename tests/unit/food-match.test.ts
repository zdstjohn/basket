import { describe, expect, it } from 'vitest';
import { cleanFoodName, readLine } from '@/lib/domain/food-name';
import { fitsFood, saysFood, storeFoodName } from '@/lib/domain/food-match';
import { buildShoppingList } from '@/lib/domain/list';
import { packagesExact, recommend, type Candidate } from '@/lib/domain/packages';
import type { Quantity, Role } from '@/lib/domain/types';
import { formatQuantity, quantityOrCount, shownNeed } from '@/lib/domain/units';
import { eachGramsKnown } from '@/lib/domain/density';
import { parseSize } from '@/lib/kroger/size';
import { productFlags } from '@/lib/list/product-flags';
import { familyOfFive } from '@/lib/fixtures/household';

/** A shelf product as a search for `food` would save it. */
let n = 0;
const shelf = (food: string, name: string, cents: number, categories: string[], sizeText = '16 oz', over: Partial<Candidate> = {}): Candidate => ({
  upc: String(++n).padStart(13, '0'), name, brand: null, sizeText, size: parseSize(sizeText, eachGramsKnown(food)), soldBy: 'UNIT',
  regularCents: cents, promoCents: null, imageUrl: null, relevant: saysFood(name, storeFoodName(food)), inStock: true, categories, ...over,
});
const pick = (food: string, role: Role, products: Candidate[], need: Quantity = quantityOrCount(1, 'tbsp'), avoid?: (c: Candidate) => boolean) =>
  recommend(food, [need], products, { role, avoid }).pick?.candidate.name ?? null;

describe('the product picked is the food on the list (real picks that were wrong)', () => {
  it('never motor oil for neutral oil', () => {
    const motor = shelf('neutral oil', 'Pennzoil 0W-20 Full Synthetic Carbon Neutral Motor Oil', 3699, ['Automotive'], '160 fl oz', { relevant: true });
    expect(pick('neutral oil', 'pantry', [motor])).toBeNull();
    expect(storeFoodName('neutral oil')).toBe('vegetable oil');
    expect(pick('neutral oil', 'pantry', [motor, shelf('neutral oil', 'Kroger 100% Pure Vegetable Oil', 300, ['Baking Goods'], '32 fl oz')])).toBe('Kroger 100% Pure Vegetable Oil');
  });
  it('never tuna for olive oil', () => {
    const food = 'extra-virgin olive oil';
    expect(pick(food, 'pantry', [
      shelf(food, 'StarKist Solid Yellowfin Tuna in Extra Virgin Olive Oil', 269, ['Canned & Packaged'], '4.5 oz'),
      shelf(food, 'Bertolli Extra Virgin Olive Oil, Rich Taste', 729, ['Baking Goods'], '16.9 fl oz'),
    ])).toBe('Bertolli Extra Virgin Olive Oil, Rich Taste');
  });
  it.each<[string, Role, [string, number, string[]], [string, number, string[]] | null]>([
    ['fettuccini', 'pantry', ['Healthy Choice Chicken Fettuccini Alfredo Frozen Meal', 299, ['Frozen']], ['Kroger Fettuccine', 399, ['Pasta, Sauces, Grain']]],
    ['dried basil', 'pantry', ['Simple Mills Almond Flour Crackers Sun-dried Tomato & Basil', 200, ['Snacks']], ['Kroger Basil Leaves Shaker', 259, ['Baking Goods']]],
    ['sweet potato', 'produce', ['Princella Cut Sweet Potato Yams in Syrup', 100, ['Canned & Packaged']], ['Red Sweet Potato', 199, ['Produce']]],
    ['jalapeño', 'produce', ['Mezzetta Sliced Jalapeños Peppers', 100, ['International']], ['Fresh Jalapeno Peppers', 179, ['Produce']]],
    ['salmon', 'fish', ['Kroger Seafood Stuffed Atlantic Salmon Portions', 900, ['Meat & Seafood']], ['Kroger Atlantic Salmon Fillet', 1099, ['Meat & Seafood']]],
    ['salt', 'pantry', ['Simple Truth Salt and Pepper Pistachio Kernels', 50, ['Snacks']], ['Kroger Iodized Salt', 100, ['Baking Goods']]],
    ['pasta', 'pantry', ['Kroger Marinara Pasta Sauce', 100, ['Pasta, Sauces, Grain']], ['Kroger Penne Rigate Pasta', 139, ['Pasta, Sauces, Grain']]],
    ['breadcrumbs', 'bakery', ['Franz Bread', 100, ['Bakery']], ['Kroger Plain Bread Crumbs', 149, ['Baking Goods']]],
    ['jalapeño', 'produce', ['Mezzetta Sliced Jalapeños Peppers', 100, ['International']], null],
  ])('%s', (food, role, wrong, right) => {
    const products = [shelf(food, wrong[0], wrong[1], wrong[2]), ...(right ? [shelf(food, right[0], right[1], right[2])] : [])];
    expect(pick(food, role, products)).toBe(right ? right[0] : null);
  });
  it('a wrong kind of product stays as an option to choose', () => {
    const food = 'jalapeño';
    const jar = shelf(food, 'Mezzetta Sliced Jalapeños Peppers', 100, ['International']);
    expect(recommend(food, [quantityOrCount(1, 'each')], [jar], { role: 'produce' }).options).toHaveLength(1);
    expect(recommend(food, [quantityOrCount(1, 'each')], [jar], { role: 'produce', chosenUpc: jar.upc }).pick?.candidate.upc).toBe(jar.upc);
  });
  it('cans asked for by the can are looked for with the cans', () => {
    const can = shelf('green chiles', 'Ortega Diced Mild Fire Roasted Green Chiles', 179, ['Canned & Packaged'], '4 oz');
    expect(pick('green chiles', 'produce', [can], quantityOrCount(2, 'can'))).toBe(can.name);
  });
  it('a product saved before aisles were kept is judged by its name alone', () => {
    expect(fitsFood({ name: 'Kroger Salted Butter Sticks' }, 'butter', 'dairy')).toBe(true);
  });
});

describe('products the app said it could not find', () => {
  it.each([
    ['Parsley', 'fresh parsley'], ['Parsley', 'parsley leaves'], ['Garlic', 'garlic cloves'], ['Kroger Tomato Puree', 'tomato purée'],
    ['Smart Way Oregano Leaves', 'dried oregano'], ['El Guapo Laurel Bay Leaves', 'bay leaf'], ['Kroger Plain Bread Crumbs', 'breadcrumbs'],
    ['Heritage Farm Bone In Skin On Chicken Wings', 'chicken wings'], ['Jumbo Red Onions', storeFoodName('purple onion')],
  ])('%s is %s', (name, food) => expect(saysFood(name, food)).toBe(true));
  it.each([['Old Bay Seasoning', 'bay leaf'], ['Garlic', 'whole cloves'], ['Penne in Olive Oil', 'olive oil']])('%s is not %s', (name, food) =>
    expect(saysFood(name, food)).toBe(false));
});

describe('package sizes', () => {
  const oz = (s: string, food = ''): number => Math.round(((parseSize(s, food ? eachGramsKnown(food) : null)?.amount ?? 0) / 28.349523125) * 100) / 100;
  it('reads sizes that were not read', () => {
    expect(oz('4 sticks / 16 oz')).toBe(16);
    expect(oz('8 slices / 7 oz')).toBe(7);
    expect(oz('net wt 16 oz (1 lb)')).toBe(16);
    expect(oz('5 onz')).toBe(5);
  });
  it('8 buns that weigh 12 oz together are not 8 packs of 12 oz', () => {
    expect(oz('8 ct / 12 oz', 'hamburger buns')).toBe(12);
    expect(oz('3 ct / 1 lb', 'ground beef')).toBe(48);
    expect(Math.ceil(packagesExact('hamburger buns', [quantityOrCount(12, 'each')], parseSize('8 ct / 12 oz', eachGramsKnown('hamburger buns'))))).toBe(2);
  });
});

describe('names and amounts read right', () => {
  it.each([['.5 oz. macaroni', 'macaroni'], ['juice of lemon', 'lemon'], ['juice of 2 lemons', 'lemons'], ['2% milk', '2% milk'], ['80/20 ground beef', '80/20 ground beef'], ['lemon juice', 'lemon juice']])(
    '%s -> %s', (raw, food) => expect(cleanFoodName(raw)).toBe(food));
  it('8 garlic is 8 cloves, and a head is a head', () => {
    expect(readLine({ canonical: 'garlic', amount: 8, unit: 'each' })).toEqual({ canonical: 'garlic', amount: 8, unit: 'clove' });
    expect(readLine({ canonical: 'garlic cloves', amount: 2, unit: 'each' })).toEqual({ canonical: 'garlic', amount: 2, unit: 'clove' });
    expect(readLine({ canonical: 'garlic', amount: 3, unit: 'large cloves' }).unit).toBe('clove');
    expect(readLine({ canonical: 'garlic', amount: 1, unit: 'head' }).unit).toBe('head');
    expect(readLine({ canonical: 'garlic powder', amount: 1, unit: 'each' }).unit).toBe('each');
  });
  it('servings of salt are to taste; servings of pasta stay', () => {
    expect(readLine({ canonical: 'salt & pepper', amount: 6, unit: 'servings' })).toMatchObject({ amount: 1, unit: 'to taste' });
    expect(readLine({ canonical: 'pasta', amount: 6, unit: 'servings' })).toMatchObject({ amount: 6, unit: 'servings' });
  });
  it('a line that is only prep words keeps them, so its meat still shows', () => {
    expect(readLine({ canonical: 'into strips', amount: 125, unit: 'gr' }).canonical).toBe('into strips');
  });
  it.each([
    [quantityOrCount(1.5, 'Tbs'), '1.5 tbsp'], [quantityOrCount(14, 'ounce can'), '14 oz'], [quantityOrCount(3, 'to taste'), 'to taste'],
    [quantityOrCount(1.9, 'each'), '2'], [quantityOrCount(15.2, 'tbsp'), '1 cup'], [quantityOrCount(3, 'pinch'), '3 pinches'],
  ])('%j shows %s', (q, words) => expect(formatQuantity(shownNeed(q))).toBe(words));
  it('salt and pepper are two things to buy, and 1 large onion joins 2 onions', () => {
    const line = (canonical: string, amount: number, unit: string, role: Role = 'pantry') => ({ canonical, qty: quantityOrCount(amount, unit), role, sources: ['A'] });
    const items = buildShoppingList({
      scaled: [line('salt and pepper', 1, 'tsp'), line('onion', 2, 'each', 'produce'), line('onion', 1, 'large', 'produce')],
      staples: [], alwaysHave: ['salt'], haveIt: new Set(), outsideBudget: new Set(), storeFor: () => 'fred_meyer', estimateFor: () => null,
    });
    expect(items.map((i) => [i.canonical, i.parts.map(formatQuantity).join(' + '), i.haveIt])).toEqual([
      ['onion', '3', false], ['black pepper', 'to taste', false], ['salt', 'to taste', true],
    ]);
  });
});

describe('an allergy the product’s name gives away', () => {
  const people = [{ ...familyOfFive[0], allergies: ['tree nuts'] }];
  it('is flagged on the row even when the dinner only says bread', () => {
    expect(productFlags(['bread', 'Franz Walnut Bread'], people, { sure: true })).toHaveLength(1);
    expect(productFlags(['bread', 'Franz White Bread'], people, { sure: true })).toHaveLength(0);
    expect(productFlags(['bread', 'Franz Walnut Bread'], [{ ...people[0], allergies: [] }])).toHaveLength(0);
  });
  it('and is never picked while there is another', () => {
    const nut = shelf('bread', 'Franz Walnut Bread', 100, ['Bakery']);
    const plain = shelf('bread', 'Franz White Bread', 300, ['Bakery']);
    const avoid = (c: Candidate) => productFlags([c.name], people).length > 0;
    expect(pick('bread', 'bakery', [nut, plain], undefined, avoid)).toBe('Franz White Bread');
    expect(pick('bread', 'bakery', [nut, plain])).toBe('Franz Walnut Bread');
  });
});
