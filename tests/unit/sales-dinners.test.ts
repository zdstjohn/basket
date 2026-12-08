import { describe, expect, it } from 'vitest';
import type { MealRow } from '@/lib/db/rows';
import { bestForFood, saleOf, type Sale, type StoreRow } from '@/lib/domain/sales';
import type { ScaledLine } from '@/lib/domain/scaling';
import type { Meal, Quantity } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import { familyOfFive } from '@/lib/fixtures/household';
import { jambalaya, pilaf, ratatouille } from '@/lib/fixtures/plan';
import {
  headlineSales, isHeadline, MAX_PACKAGES, mealSaving, organicFirstFor, planSaleFoods, saleDinners, saleFoodsIn, saleFoodsUsed, skipFood, type Skip,
} from '@/lib/sales/dinners';
import { sameFood } from '@/lib/use-up/match';
import { familyWords, onSaleLine, salesLine, savesWords } from '@/lib/sales/words';

const FL_OZ = 29.5735295625;
const OZ = 28.349523125;
const lb = (n: number): Quantity => ({ amount: n * 453.59237, kind: 'mass', base: 'g' });
const each = (n: number): Quantity => ({ amount: n, kind: 'count', base: 'each' });
const ml = (n: number): Quantity => ({ amount: n, kind: 'volume', base: 'ml' });
const oz = (n: number): Quantity => ({ amount: n * OZ, kind: 'mass', base: 'g' });

let upc = 1000000000000;
/** A sale exactly as saleOf makes it from a store row. */
function sale(food: string, o: { size: Quantity | null; regular: number; promo: number; history?: number[]; weight?: boolean; name?: string }): Sale {
  const row: StoreRow = {
    food,
    upc: String(upc++),
    name: o.name ?? food,
    sizeText: '',
    size: o.size,
    soldBy: o.weight ? 'WEIGHT' : 'UNIT',
    regularCents: o.regular,
    promoCents: o.promo,
    seenOn: '2026-11-25',
    history: o.history ?? [],
  };
  const s = saleOf(row);
  if (!s) throw new Error(`not a sale: ${food}`);
  return s;
}

const thighs = sale('chicken thighs', { size: null, regular: 299, promo: 199, history: [299, 299, 299, 299], weight: true });
const peppers = sale('bell peppers', { size: each(1), regular: 149, promo: 99 });
const milk = sale('milk', { size: ml(64 * FL_OZ), regular: 349, promo: 249 });
const oil = sale('olive oil', { size: ml(16.9 * FL_OZ), regular: 899, promo: 699 });
const pasta = sale('pasta', { size: oz(16), regular: 199, promo: 149 });
const beans = sale('black beans', { size: oz(15), regular: 129, promo: 99 });
const garlicSale = sale('garlic', { size: each(1), regular: 69, promo: 49 });

const lines: ScaledLine[] = [
  { canonical: 'chicken thighs', qty: lb(2.4), role: 'meat', sources: ['J'] },
  { canonical: 'bell pepper', qty: each(3), role: 'produce', sources: ['J'] },
  { canonical: 'chicken broth', qty: { amount: 946, kind: 'volume', base: 'ml' }, role: 'pantry', sources: ['J'] },
];
const none: Skip = { alwaysHave: [], useUp: [] };
const one = (l: ScaledLine, sales: Sale[], o: { skip?: Skip; current?: boolean } = {}) =>
  mealSaving({ lines: [l], names: [l.canonical], sales, skip: o.skip ?? none, current: o.current ?? true });

describe('the fixtures', () => {
  it('are the sales the brief names', () => {
    expect([thighs, peppers, milk, oil, pasta, beans, garlicSale].map((s) => s.offCents)).toEqual([100, 50, 100, 200, 50, 30, 20]);
    expect(thighs.thin).toBe(false);
    expect(peppers.thin).toBe(true);
    expect(MAX_PACKAGES).toBe(8);
  });
});

describe('mealSaving', () => {
  it('exact pounds, whole items, and broth is not thighs', () => {
    expect(mealSaving({ lines, names: ['chicken thighs', 'bell pepper', 'chicken broth'], sales: [thighs, peppers], skip: none, current: true }))
      .toEqual({ cents: 390, foods: ['chicken thighs', 'bell peppers'], parts: [
        { food: 'chicken thighs', cents: 240, amount: 2.4, weight: true }, { food: 'bell peppers', cents: 150, amount: 3, weight: false }] });
  });

  describe('a spoonful never saves', () => {
    it('2 tbsp olive oil is a basic: named, 0 cents', () => {
      expect(one({ canonical: 'olive oil', qty: ml(29.57), role: 'pantry', sources: ['R'] }, [oil]))
        .toEqual({ cents: 0, foods: ['olive oil'], parts: [] });
    });
    it('a quarter cup of milk is under half a carton: named, 0 cents', () => {
      expect(one({ canonical: 'milk', qty: ml(59), role: 'dairy', sources: ['R'] }, [milk]))
        .toEqual({ cents: 0, foods: ['milk'], parts: [] });
    });
    it('2 cloves of garlic add nothing: named, 0 cents', () => {
      const cloves: Quantity = { amount: 2, kind: 'count', base: 'each', countUnit: 'cloves' };
      expect(one({ canonical: 'garlic', qty: cloves, role: 'produce', sources: ['R'] }, [garlicSale]))
        .toEqual({ cents: 0, foods: ['garlic'], parts: [] });
    });
  });

  describe('real amounts', () => {
    it('12 oz of pasta is one 16 oz box', () => {
      expect(one({ canonical: 'pasta', qty: oz(12), role: 'pantry', sources: ['R'] }, [pasta]))
        .toEqual({ cents: 50, foods: ['pasta'], parts: [{ food: 'pasta', cents: 50, amount: 1, weight: false }] });
    });
    it('2 cans of black beans are two cans', () => {
      const cans: Quantity = { amount: 2, kind: 'count', base: 'each', countUnit: 'can' };
      expect(one({ canonical: 'black beans', qty: cans, role: 'veg_protein', sources: ['R'] }, [beans]))
        .toEqual({ cents: 60, foods: ['black beans'], parts: [{ food: 'black beans', cents: 60, amount: 2, weight: false }] });
    });
  });

  it('a misread size (1.5 oz against a pound needed) is over 8 packages: named, 0 cents', () => {
    const tiny = sale('pasta', { size: oz(1.5), regular: 199, promo: 149 });
    expect(one({ canonical: 'pasta', qty: lb(1), role: 'pantry', sources: ['R'] }, [tiny]))
      .toEqual({ cents: 0, foods: ['pasta'], parts: [] });
  });

  it('a week that is not current names every food and counts nothing', () => {
    expect(mealSaving({ lines, names: ['chicken thighs', 'bell pepper', 'chicken broth'], sales: [thighs, peppers], skip: none, current: false }))
      .toEqual({ cents: 0, foods: ['chicken thighs', 'bell peppers'], parts: [] });
  });

  describe('using up and always have', () => {
    const names = ['chicken thighs', 'bell pepper', 'chicken broth'];
    it('a food being used up is neither named nor counted', () => {
      const s = mealSaving({ lines, names, sales: [thighs, peppers], skip: { alwaysHave: [], useUp: ['bell peppers'] }, current: true });
      expect(s).toEqual({ cents: 240, foods: ['chicken thighs'], parts: [{ food: 'chicken thighs', cents: 240, amount: 2.4, weight: true }] });
    });
    it('an always-have food is neither named nor counted', () => {
      const s = mealSaving({ lines, names, sales: [thighs, peppers], skip: { alwaysHave: ['Chicken Thighs'], useUp: [] }, current: true });
      expect(s).toEqual({ cents: 150, foods: ['bell peppers'], parts: [{ food: 'bell peppers', cents: 150, amount: 3, weight: false }] });
    });
    it('the always-have list’s own rule stops dollars even when the sale food is another wording', () => {
      const bt = sale('boneless chicken thighs', { size: null, regular: 299, promo: 199, history: [299, 299, 299, 299], weight: true });
      const s = mealSaving({ lines: [lines[0]], names: ['chicken thighs'], sales: [bt], skip: { alwaysHave: ['chicken thighs'], useUp: [] }, current: true });
      expect(s.cents).toBe(0);
      expect(s.parts).toEqual([]);
    });
  });

  describe('strict only for dollars', () => {
    it('coconut milk never saves on milk', () => {
      const s = one({ canonical: 'coconut milk', qty: ml(400), role: 'pantry', sources: ['R'] }, [milk]);
      expect(s.cents).toBe(0);
      expect(s.parts).toEqual([]);
    });
    it('red bell pepper is named, 0 cents', () => {
      expect(one({ canonical: 'red bell pepper', qty: each(3), role: 'produce', sources: ['R'] }, [peppers]))
        .toEqual({ cents: 0, foods: ['bell peppers'], parts: [] });
    });
    it('a sale of the kind this household does not buy is named, 0 cents', () => {
      expect(one(lines[0], [{ ...thighs, kindMiss: true }])).toEqual({ cents: 0, foods: ['chicken thighs'], parts: [] });
    });
  });

  it('adds a strict food the generous reading missed', () => {
    // The names do not mention the thighs (a stale names list): the line itself still saves, and the food is named.
    const s = mealSaving({ lines: [lines[0]], names: ['rice'], sales: [thighs], skip: none, current: true });
    expect(s).toEqual({ cents: 240, foods: ['chicken thighs'], parts: [{ food: 'chicken thighs', cents: 240, amount: 2.4, weight: true }] });
  });

  it('two wordings of one sale food are one part, not two', () => {
    const two: ScaledLine[] = [
      { canonical: 'chicken thighs', qty: lb(1), role: 'meat', sources: ['J'] },
      { canonical: 'boneless chicken thighs', qty: lb(1.5), role: 'meat', sources: ['J'] },
    ];
    const s = mealSaving({ lines: two, names: ['chicken thighs', 'boneless chicken thighs'], sales: [thighs], skip: none, current: true });
    expect(s).toEqual({ cents: 250, foods: ['chicken thighs'], parts: [{ food: 'chicken thighs', cents: 250, amount: 2.5, weight: true }] });
  });

  describe('the cheapest product of the household’s kind (I2)', () => {
    const dozen = each(12);
    const store = (o: Partial<StoreRow>): StoreRow => ({
      food: 'eggs', upc: 'x', name: 'Eggs', sizeText: '12 ct', size: dozen, soldBy: 'UNIT', regularCents: 899, promoCents: 699,
      seenOn: '2026-12-02', history: [899, 899, 899, 899], ...o,
    });
    const brand = store({ upc: 'brand', name: 'Vital Farms Large Eggs' });
    const eggLine: ScaledLine = { canonical: 'eggs', qty: each(12), role: 'dairy', sources: ['F'] };

    it('a dearer sale is named but saves nothing, and gives no plan point', () => {
      const cheap = store({ upc: 'store', name: 'Kroger Large Eggs', regularCents: 349, promoCents: null, history: [349, 349, 349, 349] });
      const [eggs] = bestForFood([brand, cheap], () => false);
      expect(one(eggLine, [eggs])).toEqual({ cents: 0, foods: ['eggs'], parts: [] });
      expect(planSaleFoods([eggs], none)).toEqual([]);
      expect(headlineSales([eggs]).map((s) => s.food)).toEqual(['eggs']);
    });

    it('the cheaper sale is the one named and the one counted, not the name brand', () => {
      const cheap = store({ upc: 'store', name: 'Kroger Large Eggs', regularCents: 349, promoCents: 299, history: [349, 349, 349, 349] });
      const [eggs] = bestForFood([brand, cheap], () => false);
      expect(eggs.row.name).toBe('Kroger Large Eggs');
      expect(eggs.offCents).toBe(50);
      expect(one(eggLine, [eggs])).toEqual({ cents: 50, foods: ['eggs'], parts: [{ food: 'eggs', cents: 50, amount: 1, weight: false }] });
      expect(planSaleFoods([eggs], none)).toEqual(['eggs']);
    });

    it('the sale that is the cheapest keeps its own saving', () => {
      const [eggs] = bestForFood([brand], () => false);
      expect(one(eggLine, [eggs]).cents).toBe(200);
    });
  });

  it('no sales, no foods', () => {
    expect(mealSaving({ lines, names: ['chicken thighs'], sales: [], skip: none, current: true })).toEqual({ cents: 0, foods: [], parts: [] });
  });
});

/** A saved-meal row as the database gives it, from a fixture meal. */
const row = (m: Meal, o: Partial<{ id: string; ingredients: unknown }> = {}): MealRow =>
  ({
    id: o.id ?? m.id,
    name: m.name,
    base_servings: m.baseServings,
    ingredients: o.ingredients ?? m.ingredients,
    veg_swap: m.vegSwap,
    everyone_vegetarian: m.everyoneVegetarian,
    is_favorite: true,
    person_changes: [],
    source_url: null,
    times_planned: 1,
  }) as unknown as MealRow;

const answer = (mealId: string, eatenOn: string, liked: number, of: number): Verdict => ({
  mealId,
  eatenOn,
  status: 'answered',
  votes: Object.fromEntries(Array.from({ length: of }, (_, i) => [`p${i}`, i < liked ? 'up' : 'down'])),
});

describe('saleDinners', () => {
  const sales = [thighs, peppers, oil];
  it('puts the dinner that saves most first and leaves out the ones that use no sale', () => {
    const out = saleDinners([row(pilaf), row(ratatouille), row(jambalaya)], familyOfFive, sales, none, [], true);
    expect(out.map((d) => d.row.id)).toEqual(['jambalaya', 'ratatouille']);
    expect(out[1].saving.foods).toEqual(['bell peppers', 'olive oil']);
    expect(out[0].saving.cents).toBeGreaterThan(out[1].saving.cents);
  });
  it('the vegetarian swap never removes the thighs the others eat', () => {
    const [j] = saleDinners([row(jambalaya)], familyOfFive, sales, none, [], true);
    expect(j.saving.foods).toContain('chicken thighs');
    const part = j.saving.parts.find((p) => p.food === 'chicken thighs');
    expect(part?.weight).toBe(true);
    expect(part?.amount).toBeGreaterThan(0);
    expect(part?.cents).toBeGreaterThan(0);
  });
  it('drops a retired dinner and one with no ingredients', () => {
    const verdicts = [answer('jambalaya', '2026-11-20', 1, 5), answer('jambalaya', '2026-11-27', 1, 5)];
    const out = saleDinners([row(jambalaya), row(ratatouille), row(ratatouille, { id: 'empty', ingredients: [] })], familyOfFive, sales, none, verdicts, true);
    expect(out.map((d) => d.row.id)).toEqual(['ratatouille']);
  });
  it('orders by foods when nothing saves, then in favorites order', () => {
    const out = saleDinners([row(jambalaya), row(ratatouille)], familyOfFive, [peppers, oil], none, [], false);
    expect(out.map((d) => [d.row.id, d.saving.cents])).toEqual([['ratatouille', 0], ['jambalaya', 0]]);
    const liked = [answer('jambalaya', '2026-11-27', 5, 5)];
    const tie = saleDinners([row(ratatouille), row(jambalaya)], familyOfFive, [peppers], none, liked, false);
    expect(tie.map((d) => d.row.id)).toEqual(['jambalaya', 'ratatouille']);
  });
  it('is empty with no sales', () => {
    expect(saleDinners([row(jambalaya)], familyOfFive, [], none, [], true)).toEqual([]);
  });
});

describe('isHeadline', () => {
  it('is a non-basic sale at least 50¢ off', () => {
    expect(isHeadline(thighs)).toBe(true);
    expect(isHeadline(peppers)).toBe(true);
    expect(isHeadline(beans)).toBe(false);
    expect(isHeadline(garlicSale)).toBe(false);
    expect(isHeadline(oil)).toBe(false);
  });
});

describe('skipFood', () => {
  it('skips by always-have key and by what a use-up food covers', () => {
    expect(skipFood('bell peppers', { alwaysHave: ['Bell Pepper'], useUp: [] })).toBe(true);
    expect(skipFood('bell peppers', { alwaysHave: [], useUp: ['bell pepper'] })).toBe(true);
    expect(skipFood('chicken thighs', { alwaysHave: [], useUp: ['boneless chicken thighs'] })).toBe(true);
    expect(skipFood('chicken thighs', none)).toBe(false);
    expect(skipFood('chicken thighs', { alwaysHave: ['chicken'], useUp: ['chicken'] })).toBe(false);
  });
});

describe('saleFoodsIn', () => {
  it('names the headline sale foods raw lines use', () => {
    expect(saleFoodsIn(['1 lb boneless chicken thighs', '2 cups chicken broth'], [thighs])).toEqual(['chicken thighs']);
    expect(saleFoodsIn(['3 cloves garlic'], [garlicSale])).toEqual([]);
    expect(saleFoodsIn(['2 tbsp olive oil'], [oil])).toEqual([]);
    expect(saleFoodsIn([], [thighs])).toEqual([]);
  });
});

// I1: a sale claim is never made for a line that is another food ("coconut milk" is not milk).
describe('saleFoodsUsed: sale words', () => {
  it.each<[string, string]>([
    ['2 jalapeños, diced', 'jalapenos'],
    ['2 jalapenos, diced', 'jalapenos'],
    ['1 cup half and half', 'half and half'],
    ['1/2 cup half & half', 'half and half'],
  ])('“%s” uses %s', (line, food) => {
    expect(saleFoodsUsed([line], [food])).toEqual([food]);
  });
});

describe('saleFoodsUsed', () => {
  it.each<[string, string, string]>([
    ['1 can coconut milk', 'milk', 'a longer basket food claims the line'],
    ['1 cup almond milk', 'milk', 'an avoid word of milk'],
    ['1 cup oat milk', 'milk', 'an avoid word of milk'],
    ['sweetened condensed milk', 'milk', 'an avoid word of milk'],
    ['2 sweet potatoes', 'potatoes', 'a longer basket food claims the line'],
    ['1 pint grape tomatoes', 'grapes', 'an avoid word of grapes'],
    ['2 tbsp grape jelly', 'grapes', 'an avoid word of grapes'],
    ['1 cup cherry tomatoes', 'tomatoes', 'a longer basket food claims the line'],
    ['1 (15 oz) can diced tomatoes', 'tomatoes', 'an avoid word of tomatoes'],
    ['1/2 cup bread crumbs', 'bread', 'an avoid word of bread'],
    ['4 slices garlic bread', 'bread', 'an avoid word of bread'],
    ['2 tbsp apple cider vinegar', 'apples', 'an avoid word of apples'],
    ['1 can cream of mushroom soup', 'mushrooms', 'an avoid word of mushrooms'],
  ])('“%s” does not use %s (%s)', (line, food) => {
    expect(saleFoodsUsed([line], [food])).toEqual([]);
  });

  it.each<[string, string]>([
    ['2 cups milk', 'milk'],
    ['1 cup whole milk', 'milk'],
    ['1 can coconut milk', 'coconut milk'],
    ['2 sweet potatoes', 'sweet potatoes'],
    ['4 russet potatoes', 'potatoes'],
    ['1 lb grapes', 'grapes'],
    ['1 cup cherry tomatoes', 'cherry tomatoes'],
    ['3 roma tomatoes', 'tomatoes'],
    ['2 slices sandwich bread', 'bread'],
    ['2 apples, sliced', 'apples'],
    ['8 oz mushrooms', 'mushrooms'],
    ['1 lb boneless chicken thighs', 'chicken thighs'],
    ['1 red onion', 'red onions'],
    ['2 onions', 'onions'],
  ])('“%s” still uses %s', (line, food) => {
    expect(saleFoodsUsed([line], [food])).toEqual([food]);
  });

  it('a line that is another food does not hide the food on another line', () => {
    expect(saleFoodsUsed(['1 can coconut milk', '1 cup milk'], ['milk'])).toEqual(['milk']);
  });

  it('keeps the order of the foods given', () => {
    expect(saleFoodsUsed(['2 cups milk', '1 lb chicken thighs'], ['chicken thighs', 'milk'])).toEqual(['chicken thighs', 'milk']);
  });

  const coconut = sale('milk', { size: ml(64 * FL_OZ), regular: 349, promo: 249 });
  it('the dinner tile does not name milk for coconut milk', () => {
    const l: ScaledLine = { canonical: 'coconut milk', qty: ml(400), role: 'pantry', sources: ['R'] };
    expect(one(l, [coconut])).toEqual({ cents: 0, foods: [], parts: [] });
  });
  it('the search card does not name milk, potatoes or grapes for the other food', () => {
    const potatoes = sale('potatoes', { size: lb(5), regular: 499, promo: 349 });
    const grapes = sale('grapes', { size: null, regular: 299, promo: 199, weight: true });
    const raw = ['1 can coconut milk', '2 sweet potatoes', '1 pint grape tomatoes'];
    expect(saleFoodsIn(raw, [coconut, potatoes, grapes])).toEqual([]);
    expect(saleFoodsIn(['2 cups milk', '4 russet potatoes', '1 lb red grapes'], [coconut, potatoes, grapes])).toEqual(['milk', 'potatoes', 'grapes']);
  });
});

describe('planSaleFoods', () => {
  it('keeps headline sales of the household’s kind that are not skipped', () => {
    const miss = { ...peppers, kindMiss: true };
    expect(planSaleFoods([thighs, miss, milk, oil, beans], { alwaysHave: ['milk'], useUp: [] })).toEqual(['chicken thighs']);
    expect(planSaleFoods([thighs, peppers, milk], none)).toEqual(['chicken thighs', 'bell peppers', 'milk']);
  });
});

describe('organicFirstFor', () => {
  it('is organic-first only for a Prefer-organic household and an organic kind of food', () => {
    expect(organicFirstFor(false)('chicken thighs')).toBe(false);
    expect(organicFirstFor(true)('chicken thighs')).toBe(true);
    expect(organicFirstFor(true)('pasta')).toBe(false);
  });
});

describe('sameFood', () => {
  it('is coversItem without the role rule', () => {
    expect(sameFood('chicken thighs', { canonical: 'boneless skinless chicken thighs', role: 'meat' })).toBe(true);
    expect(sameFood('pasta', { canonical: 'pasta', role: 'pantry' })).toBe(true);
    expect(sameFood('milk', { canonical: 'coconut milk', role: 'pantry' })).toBe(false);
  });
});

// The words in lib/sales/words.ts trust what they are given, so these callers decide what may reach them.
describe('what the words are given', () => {
  const kindMiss = { ...peppers, kindMiss: true };
  const all = [thighs, beans, oil, garlicSale, kindMiss, milk];
  it('headlineSales drops under-50¢ sales, pantry basics and the kind the household does not buy', () => {
    expect(headlineSales(all).map((s) => s.food)).toEqual(['chicken thighs', 'milk']);
    expect(salesLine(headlineSales(all), 'Fred Meyer')).toBe('On sale at Fred Meyer: chicken thighs, milk');
    expect(salesLine(headlineSales([beans, oil, garlicSale, kindMiss]), 'Fred Meyer')).toBeNull();
  });
  it('a search card names only headline sales of the household’s kind', () => {
    const raw = ['1 lb chicken thighs', '2 cans black beans', '2 tbsp olive oil', '3 cloves garlic', '2 bell peppers'];
    expect(onSaleLine(saleFoodsIn(raw, all))).toEqual({ strong: 'On sale:', rest: 'chicken thighs' });
    expect(onSaleLine(saleFoodsIn(raw.slice(1), all))).toBeNull();
  });
  it('a food that does not qualify for dollars reaches the words with 0 cents: named, never "Saves about"', () => {
    const cloves: Quantity = { amount: 2, kind: 'count', base: 'each', countUnit: 'cloves' };
    const tiny = sale('pasta', { size: oz(1.5), regular: 199, promo: 149 });
    const cases: [ScaledLine, Sale[], boolean][] = [
      [{ canonical: 'milk', qty: ml(59), role: 'dairy', sources: ['R'] }, [milk], true], // under half a carton
      [{ canonical: 'olive oil', qty: ml(29.57), role: 'pantry', sources: ['R'] }, [oil], true], // a basic
      [{ canonical: 'garlic', qty: cloves, role: 'produce', sources: ['R'] }, [garlicSale], true], // need of 0
      [{ canonical: 'pasta', qty: lb(1), role: 'pantry', sources: ['R'] }, [tiny], true], // over 8 packages
      [lines[0], [{ ...thighs, kindMiss: true }], true], // not the household's kind
      [lines[0], [thighs], false], // not current
    ];
    for (const [l, sales, current] of cases) {
      const s = one(l, sales, { current });
      expect(s.cents).toBe(0);
      expect(s.parts).toEqual([]);
      expect(savesWords(s)?.strong).toBe('On sale:');
    }
  });
  it('dollars count only the foods that qualify', () => {
    const mixed: ScaledLine[] = [lines[0], { canonical: 'milk', qty: ml(59), role: 'dairy', sources: ['R'] }];
    const s = mealSaving({ lines: mixed, names: ['chicken thighs', 'milk'], sales: [thighs, milk], skip: none, current: true });
    expect(s.cents).toBe(240);
    expect(savesWords(s)).toEqual({ strong: 'Saves about $2', rest: 'chicken thighs, milk', joiner: ' · ' });
    expect(s.parts.map(familyWords)).toEqual([{ strong: 'Saves about $2', rest: '2.4 lb for your family' }]);
    const full = mealSaving({ lines, names: ['chicken thighs', 'bell pepper', 'chicken broth'], sales: [thighs, peppers], skip: none, current: true });
    expect(savesWords(full)).toEqual({ strong: 'Saves about $4', rest: 'chicken thighs, bell peppers', joiner: ' · ' });
  });
});
