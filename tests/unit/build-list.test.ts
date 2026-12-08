import { describe, expect, it } from 'vitest';
import { familyOfFive } from '@/lib/fixtures/household';
import { soup } from '@/lib/fixtures/soup';
import type { Meal, PersonChange } from '@/lib/domain/types';
import { listTotals } from '@/lib/domain/list';
import { mergeFlags, writeFlags } from '@/lib/list/state';
import { reviewLines } from '@/lib/list/review';
import type { Candidate } from '@/lib/domain/packages';
import { parseSize } from '@/lib/kroger/size';
import type { ItemState } from '@/lib/db/queries/list';
import type { Choice, MatchRow } from '@/lib/list/matches';
import type { PriceRow } from '@/lib/list/prices';
import { buildList, type ListInputs } from '@/lib/useWeekList';
import { tacos } from '@/lib/fixtures/tacos';
import { scaleMeal } from '@/lib/domain/scaling';
import { weekEntries } from '@/lib/list/entries';
import type { ScaledLine } from '@/lib/domain/scaling';
import type { Basic } from '@/lib/domain/basics';
import { safewayCounted } from '@/lib/list/prices';
import { sourceName } from '@/lib/week/basics-copy';
import { tacosRow, wm } from './leftover-fixtures';

const LOC = '70100023';
const flags = (o: Partial<ItemState> = {}): ItemState => ({ have_it: false, checked: false, outside_budget: false, ...o });

const cand = (upc: string, sizeText: string, regularCents: number, over: Partial<Candidate> = {}): Candidate => ({
  upc,
  name: `Product ${upc}`,
  brand: null,
  sizeText,
  size: parseSize(sizeText),
  soldBy: 'UNIT',
  regularCents,
  promoCents: null,
  imageUrl: null,
  relevant: true,
  inStock: true,
  ...over,
});
const match = (canonical: string, candidates: Candidate[], over: Partial<MatchRow> = {}): MatchRow => ({
  canonical,
  locationId: LOC,
  term: canonical,
  candidates,
  fetchedAt: new Date().toISOString(),
  ...over,
});
const price = (canonical: string, source: PriceRow['source'], centsPerBase = 1, store: PriceRow['store'] = 'fred_meyer'): PriceRow => ({
  canonical,
  store,
  kind: 'mass',
  centsPerBase,
  source,
});

const base = (over: Partial<ListInputs> = {}): ListInputs => ({
  entries: [],
  people: [],
  staples: [
    { canonical: 'olive oil', amount: 1.9, unit: 'tbsp', role: 'pantry' },
    { canonical: 'chicken thighs', amount: 11.2, unit: 'oz', role: 'meat' },
    { canonical: 'black beans', amount: 2, unit: 'cans', role: 'veg_protein' },
  ],
  alwaysHave: [],
  itemState: {},
  itemStores: [],
  categoryStore: {},
  prices: [],
  matches: [],
  choices: [],
  locationId: LOC,
  ...over,
});

const OIL = match('olive oil', [cand('0000000000001', '16.9 fl oz', 799, { promoCents: 699 })]);
const CHICKEN = match('chicken thighs', [cand('0000000000002', '1 lb', 399, { soldBy: 'WEIGHT' })]);
const BEANS = match('black beans', [cand('0000000000003', '15 oz', 125), cand('0000000000004', '15 oz', 200)]);
const all = [OIL, CHICKEN, BEANS];
const byKey = (b: ReturnType<typeof buildList>, k: string) => b.items.find((i) => i.key === k)!;

describe('buildList in product mode', () => {
  it('prices the whole package, not the fraction used', () => {
    const b = buildList(base({ matches: all }));
    expect(b.productMode).toBe(true);
    expect(byKey(b, 'olive oil').estimateCents).toBe(699);
    expect(b.products['olive oil'].pick?.count).toBe(1);
  });

  it('prices by-the-pound meat at the shelf price and marks it approximate', () => {
    const b = buildList(base({ matches: all }));
    expect(byKey(b, 'chicken thighs').estimateCents).toBe(399);
    expect(b.products['chicken thighs'].pick?.approx).toBe(true);
  });

  it('buys one package per can', () => {
    const b = buildList(base({ matches: all }));
    expect(byKey(b, 'black beans').estimateCents).toBe(250);
    expect(b.products['black beans'].pick?.count).toBe(2);
  });

  it('follows the saved package count', () => {
    const b = buildList(base({ matches: all, itemState: { 'black beans': { ...flags(), pack_count: 3 } } }));
    expect(byKey(b, 'black beans').estimateCents).toBe(375);
  });

  it("uses the household's remembered product", () => {
    const choices: Choice[] = [{ canonical: 'black beans', upc: '0000000000004', searchTerm: null }];
    const b = buildList(base({ matches: all, choices }));
    expect(b.products['black beans'].pick?.candidate.upc).toBe('0000000000004');
    expect(byKey(b, 'black beans').estimateCents).toBe(400);
  });

  it('never guesses: no match means no price, even with an AI price saved', () => {
    const b = buildList(base({ matches: [], prices: [price('olive oil', 'ai')] }));
    expect(byKey(b, 'olive oil').estimateCents).toBeNull();
    expect(b.products['olive oil']).toBeUndefined();
  });

  it('a match with no candidates has no price either', () => {
    const b = buildList(base({ matches: [match('olive oil', [])], prices: [price('olive oil', 'ai')] }));
    expect(byKey(b, 'olive oil').estimateCents).toBeNull();
    expect(b.products['olive oil'].pick).toBeNull();
  });

  it('keeps a price you typed when there is no product', () => {
    const typed: PriceRow = { canonical: 'olive oil', store: 'fred_meyer', kind: 'volume', centsPerBase: 5, source: 'user' };
    const b = buildList(base({ matches: [], prices: [typed] }));
    expect(byKey(b, 'olive oil').estimateCents).toBe(Math.round(5 * byKey(b, 'olive oil').qty.amount));
  });

  it('ignores matches from another store', () => {
    const b = buildList(base({ matches: [match('olive oil', OIL.candidates, { locationId: 'other' })] }));
    expect(byKey(b, 'olive oil').estimateCents).toBeNull();
  });

  it('totals add up the package prices, leaving out have-it and outside-budget foods', () => {
    const b = buildList(base({ matches: all, itemState: { 'olive oil': flags({ have_it: true }), 'black beans': flags({ outside_budget: true }) } }));
    expect(listTotals(b.items).totalCents).toBe(399);
    expect(listTotals(buildList(base({ matches: all })).items).totalCents).toBe(699 + 399 + 250);
  });
});

describe('buildList prices at the other stores', () => {
  const amazon = { itemStores: [['olive oil', 'amazon']] as ListInputs['itemStores'] };
  it('an AI price on Amazon is not a price', () => {
    const b = buildList(base({ ...amazon, prices: [{ ...price('olive oil', 'ai'), store: 'amazon', kind: 'volume' }] }));
    expect(byKey(b, 'olive oil').estimateCents).toBeNull();
    expect(b.priceSource['olive oil']).toBeUndefined();
  });
  it('a price you typed counts', () => {
    const typed: PriceRow = { canonical: 'olive oil', store: 'amazon', kind: 'volume', centsPerBase: 2, source: 'user' };
    const b = buildList(base({ ...amazon, prices: [typed] }));
    expect(byKey(b, 'olive oil').estimateCents).toBe(Math.round(2 * byKey(b, 'olive oil').qty.amount));
    expect(b.priceSource['olive oil']).toBe('user');
  });
});

describe('buildList with no store chosen', () => {
  it('keeps the old estimates', () => {
    const prices: PriceRow[] = [{ canonical: 'olive oil', store: 'fred_meyer', kind: 'volume', centsPerBase: 2, source: 'ai' }];
    const b = buildList(base({ locationId: null, matches: all, prices }));
    expect(b.productMode).toBe(false);
    expect(byKey(b, 'olive oil').estimateCents).toBe(Math.round(2 * byKey(b, 'olive oil').qty.amount));
    expect(b.priceSource['olive oil']).toBe('ai');
    expect(b.products).toEqual({});
  });
});

describe('buildList reads an old cache', () => {
  it('builds without matches, choices or a store', () => {
    const old = base() as Partial<ListInputs>;
    delete old.matches;
    delete old.choices;
    delete old.locationId;
    const b = buildList(old as ListInputs);
    expect(b.productMode).toBe(false);
    expect(b.items).toHaveLength(3);
  });
});

describe('leftover nights and the list', () => {
  const people = familyOfFive;
  const mealsMap = new Map([[tacosRow.id, tacosRow]]);
  const cook7_6 = wm('a', 'wed', tacosRow.id, { servings_override: 7.6 });
  const leftoverFri = wm('b', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' });
  const inputs = (entries: ListInputs['entries']): ListInputs => base({ entries, people, staples: [] });
  const grams = (i: { qty: { amount: number } }) => i.qty.amount;
  const row = (b: ReturnType<typeof buildList>, food: string) => byKey(b, food);

  it('cook double scales every food (and the swap) by two before packing, and the leftovers night adds nothing', () => {
    const single = buildList(inputs([{ meal: tacos, servings: null }]));
    const doubled = buildList(inputs(weekEntries([cook7_6, leftoverFri], mealsMap)));
    // The list rounds counts (cans, onions) up to whole ones, so exact doubling is checked on the scaled
    // amounts that feed it, and on the mass row of the finished list.
    const once = scaleMeal(tacos, people);
    const twice = scaleMeal(tacos, people, 7.6);
    for (const food of ['boneless chicken thighs', 'black beans', 'yellow onion', 'corn tortillas']) {
      const a = once.find((l) => l.canonical === food)!;
      const b = twice.find((l) => l.canonical === food)!;
      expect(b.qty.amount).toBeCloseTo(2 * a.qty.amount, 6);
    }
    expect(grams(row(doubled, 'boneless chicken thighs'))).toBeCloseTo(2 * grams(row(single, 'boneless chicken thighs')), 3);
    for (const food of ['black beans', 'yellow onion', 'corn tortillas']) {
      expect(grams(row(doubled, food))).toBe(Math.ceil(twice.find((l) => l.canonical === food)!.qty.amount - 1e-9));
    }
    expect(doubled.items).toHaveLength(single.items.length);
  });

  it('a cook-double week buys exactly what two separate dinners of that meal buy, row by row, and costs the same', () => {
    const prices = [
      match('boneless chicken thighs', [cand('0000000000011', '1 lb', 399, { soldBy: 'WEIGHT' })]),
      match('black beans', [cand('0000000000012', '15 oz', 125)]),
      match('yellow onion', [cand('0000000000013', '1 each', 100)]),
      match('corn tortillas', [cand('0000000000014', '12 each', 250)]),
    ];
    const withPrices = (entries: ListInputs['entries']): ListInputs => base({ entries, people, staples: [], matches: prices });
    const cookDoubleWeek = buildList(withPrices(weekEntries([cook7_6, leftoverFri], mealsMap)));
    const twoDinners = buildList(withPrices([{ meal: tacos, servings: null }, { meal: tacos, servings: null }]));
    const rows = (b: ReturnType<typeof buildList>) => b.items.map((i) => [i.key, i.qty.amount, i.qty.kind]).sort();
    expect(rows(cookDoubleWeek)).toEqual(rows(twoDinners));
    const amt = (food: string) => cookDoubleWeek.items.find((i) => i.key === food)!.qty.amount;
    expect(Math.round(amt('boneless chicken thighs'))).toBe(635);
    expect([amt('black beans'), amt('yellow onion'), amt('corn tortillas')]).toEqual([1, 2, 23]);
    expect(cookDoubleWeek.items.map((i) => i.estimateCents)).toEqual(twoDinners.items.map((i) => i.estimateCents));
    expect(listTotals(cookDoubleWeek.items).totalCents).toBe(listTotals(twoDinners.items).totalCents);
    expect(listTotals(cookDoubleWeek.items).totalCents).toBeGreaterThan(listTotals(buildList(withPrices([{ meal: tacos, servings: null }])).items).totalCents);
  });

  it('a phone on the last release adds nothing for a leftovers night either', () => {
    const old = buildList(inputs([{ meal: tacos, servings: 7.6 }, { meal: tacos, servings: 0 }]));
    const now = buildList(inputs([{ meal: tacos, servings: 7.6 }]));
    expect(old.items.map((i) => [i.key, i.parts])).toEqual(now.items.map((i) => [i.key, i.parts]));
  });
});

describe('buildList with a person’s changes', () => {
  const zucchini = { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' as const };
  const withChanges = (personChanges: PersonChange[]): ListInputs =>
    base({ staples: [], entries: [{ meal: { ...soup, personChanges }, servings: null }], people: familyOfFive });
  const row = (b: ReturnType<typeof buildList>, k: string) => b.items.find((i) => i.key === k);

  it('buys less of a food one person has left out', () => {
    const plain = buildList(withChanges([]));
    const b = buildList(withChanges([{ personId: 'daughter-4', food: 'mushrooms', action: 'leave_out' }]));
    // 8 oz x (3.8 / 4) x (3.3 / 3.8) = 6.6 oz
    expect(row(b, 'cremini mushrooms')!.qty.amount).toBeCloseTo(6.6 * 28.3495, 1);
    expect(row(b, 'white beans')!.qty).toEqual(row(plain, 'white beans')!.qty);
  });
  it('adds a row for the swap', () => {
    const b = buildList(withChanges([{ personId: 'daughter-4', food: 'mushrooms', action: 'swap', swap: zucchini }]));
    expect(row(b, 'zucchini')).toBeDefined();
  });
  it('has no row when all five leave the food out', () => {
    const b = buildList(withChanges(familyOfFive.map((p) => ({ personId: p.id, food: 'mushrooms', action: 'leave_out' as const }))));
    expect(row(b, 'cremini mushrooms')).toBeUndefined();
  });
  it('opens a list cached before this release', () => {
    const cachedMeal: Meal = { id: soup.id, name: soup.name, baseServings: 4, ingredients: soup.ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: false };
    const cachedPeople = familyOfFive.map(({ id, name, age, diet, appetite, dislikes }) => ({ id, name, age, diet, appetite, dislikes }));
    const old = base({ staples: [], entries: [{ meal: cachedMeal, servings: null }], people: cachedPeople });
    expect(() => buildList(old)).not.toThrow();
    expect(buildList(old)).toEqual(buildList(withChanges([])));
  });
});

describe('buildList with Prefer organic', () => {
  const BEANS_O = match('black beans', [
    cand('0000000000003', '15 oz', 125, { name: 'Kroger Black Beans' }),
    cand('0000000000004', '15 oz', 200, { name: 'Simple Truth Organic Black Beans' }),
  ]);
  const OIL_O = match('olive oil', [
    cand('0000000000001', '16.9 fl oz', 699, { name: 'Kroger Olive Oil' }),
    cand('0000000000005', '16.9 fl oz', 999, { name: 'Simple Truth Organic Olive Oil' }),
  ]);
  const matches = [BEANS_O, OIL_O, CHICKEN];

  it('picks organic for a kind of food it applies to, and the total follows', () => {
    const b = buildList(base({ matches, preferOrganic: true }));
    expect(b.products['black beans'].pick?.candidate.upc).toBe('0000000000004');
    expect(byKey(b, 'black beans').estimateCents).toBe(400);
    expect(listTotals(b.items).totalCents).toBe(listTotals(buildList(base({ matches })).items).totalCents + 150);
  });
  it('leaves pantry foods at the cheapest', () => {
    const b = buildList(base({ matches, preferOrganic: true }));
    expect(b.products['olive oil'].pick?.candidate.upc).toBe('0000000000001');
  });
  it('is the cheapest again with the switch off, or from an old cache', () => {
    expect(buildList(base({ matches, preferOrganic: false })).products['black beans'].pick?.candidate.upc).toBe('0000000000003');
    expect(buildList(base({ matches })).products['black beans'].pick?.candidate.upc).toBe('0000000000003');
  });
  it('leaves a food with its own search words, or a chosen product, alone', () => {
    const own: Choice[] = [{ canonical: 'black beans', upc: null, searchTerm: 'cheap black beans' }];
    const ownRow = { ...BEANS_O, term: 'cheap black beans' };
    expect(buildList(base({ matches: [ownRow], choices: own, preferOrganic: true })).products['black beans'].pick?.candidate.upc).toBe('0000000000003');
    const chosen: Choice[] = [{ canonical: 'black beans', upc: '0000000000003', searchTerm: null }];
    expect(buildList(base({ matches, choices: chosen, preferOrganic: true })).products['black beans'].pick?.candidate.upc).toBe('0000000000003');
  });
});

describe('buildList with this week’s use-it-up foods', () => {
  const ZUC = match('zucchini', [cand('0000000000021', '1 lb', 199, { soldBy: 'WEIGHT' })]);
  const NOODLES = match('zucchini noodles', [cand('0000000000022', '10 oz', 349)]);
  const dinner = (ingredients: Meal['ingredients']): Meal => ({
    id: 'use-up-dinner', name: 'Use-up dinner', baseServings: 4, ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: false,
  });
  const zucWeek = dinner([
    { canonical: 'zucchini', amount: 16, unit: 'oz', role: 'produce' },
    { canonical: 'zucchini noodles', amount: 10, unit: 'oz', role: 'produce' },
  ]);
  const week = (over: Partial<ListInputs> = {}): ListInputs =>
    base({ entries: [{ meal: zucWeek, servings: null }], people: familyOfFive, matches: [...all, ZUC, NOODLES], ...over });
  const guess = (over: Partial<ListInputs> = {}): ListInputs =>
    week({ locationId: null, prices: [price('zucchini', 'ai', 1), price('zucchini noodles', 'ai', 2)], ...over });

  it('marks the row a food covers "I have it", using it up, and leaves the longer name to buy', () => {
    const b = buildList(week({ useUp: ['zucchini'] }));
    expect(byKey(b, 'zucchini').haveIt).toBe(true);
    expect(byKey(b, 'zucchini').usingUp).toEqual(['zucchini']);
    expect(byKey(b, 'zucchini noodles').haveIt).toBe(false);
    expect(byKey(b, 'zucchini noodles').usingUp).toBeUndefined();
  });
  it('drops the total by exactly the covered row’s price, guessing', () => {
    const before = buildList(guess({ useUp: [] }));
    const after = buildList(guess({ useUp: ['zucchini'] }));
    const cents = byKey(after, 'zucchini').estimateCents!;
    expect(cents).toBeGreaterThan(0);
    expect(cents).toBe(byKey(before, 'zucchini').estimateCents);
    expect(listTotals(after.items).totalCents).toBe(listTotals(before.items).totalCents - cents);
  });
  it('drops the total by exactly the covered row’s price, with real products', () => {
    const before = buildList(week({ useUp: [] }));
    const after = buildList(week({ useUp: ['zucchini'] }));
    const cents = byKey(after, 'zucchini').estimateCents!;
    expect(cents).toBeGreaterThan(0);
    expect(after.products['zucchini'].pick?.totalCents).toBe(cents);
    expect(listTotals(after.items).totalCents).toBe(listTotals(before.items).totalCents - cents);
  });
  it('the total goes back up once the food is off Use it up ("I need it")', () => {
    const covered = buildList(week({ useUp: ['zucchini'] }));
    const back = buildList(week({ useUp: [] }));
    expect(byKey(back, 'zucchini').haveIt).toBe(false);
    expect(listTotals(back.items).totalCents).toBe(listTotals(covered.items).totalCents + byKey(covered, 'zucchini').estimateCents!);
  });
  it('sends no zucchini to the cart', () => {
    const b = buildList(week({ useUp: ['zucchini'] }));
    const { lines } = reviewLines(b.items, b.products);
    expect(lines.map((l) => l.canonical)).not.toContain('zucchini');
    expect(lines.map((l) => l.canonical)).toContain('zucchini noodles');
  });
  it('no foods (or an older cache with none) builds today’s list', () => {
    const old = week();
    delete old.useUp;
    const none = buildList(old);
    expect(none).toEqual(buildList(week({ useUp: [] })));
    expect(none.items.some((i) => 'usingUp' in i)).toBe(false);
    expect(buildList(base()).items.some((i) => 'usingUp' in i)).toBe(false);
  });
  it('an always-have row is never using it up', () => {
    const b = buildList(week({ alwaysHave: ['zucchini'], useUp: ['zucchini'] }));
    expect(byKey(b, 'zucchini').haveIt).toBe(true);
    expect(byKey(b, 'zucchini').usingUp).toBeUndefined();
  });
  it('a row with Staples among its sources stays to buy', () => {
    const milkWeek = dinner([{ canonical: 'milk', amount: 1, unit: 'cup', role: 'dairy' }]);
    const b = buildList(
      base({
        entries: [{ meal: milkWeek, servings: null }],
        people: familyOfFive,
        staples: [{ canonical: 'milk', amount: 1, unit: 'gallon', role: 'dairy' }],
        useUp: ['milk'],
      }),
    );
    expect(byKey(b, 'milk').sources).toContain('Staples');
    expect(byKey(b, 'milk').sources).toContain('Use-up dinner');
    expect(byKey(b, 'milk').haveIt).toBe(false);
    expect(byKey(b, 'milk').usingUp).toBeUndefined();
  });
  it('a pantry row stays to buy', () => {
    const canWeek = dinner([{ canonical: 'diced tomatoes', amount: 1, unit: 'can', role: 'pantry' }]);
    const tomatoes = buildList(base({ entries: [{ meal: canWeek, servings: null }], people: familyOfFive, staples: [], useUp: ['tomatoes'] }));
    expect(byKey(tomatoes, 'diced tomatoes').haveIt).toBe(false);
    expect(byKey(tomatoes, 'diced tomatoes').usingUp).toBeUndefined();
    const same = buildList(base({ entries: [{ meal: canWeek, servings: null }], people: familyOfFive, staples: [], useUp: ['diced tomatoes'] }));
    expect(byKey(same, 'diced tomatoes').haveIt).toBe(false);
  });
  it('a row already flagged "I have it" is using it up too, so one "I need it" clears both', () => {
    const b = buildList(week({ itemState: { zucchini: flags({ have_it: true }) }, useUp: ['zucchini'] }));
    expect(byKey(b, 'zucchini').haveIt).toBe(true);
    expect(byKey(b, 'zucchini').usingUp).toEqual(['zucchini']);
  });
  it('only the foods that cover the row are named on it', () => {
    const pepperWeek = dinner([{ canonical: 'bell pepper', amount: 2, unit: 'each', role: 'produce' }]);
    const b = buildList(base({ entries: [{ meal: pepperWeek, servings: null }], people: familyOfFive, staples: [], useUp: ['pepper', 'bell peppers'] }));
    expect(byKey(b, 'bell pepper').usingUp).toEqual(['bell peppers']);
  });
  it('regression guard: writes no "I have it" flag for a covered row when another flag is tapped (mergeFlags reads stored state, never the built row)', () => {
    const raw = week({ useUp: ['zucchini'] });
    expect(byKey(buildList(raw), 'zucchini').haveIt).toBe(true);
    const merged = mergeFlags(raw.itemState, ['zucchini'], { outside_budget: true })['zucchini'];
    expect(writeFlags(merged, { outside_budget: true })).toEqual({ have_it: false, checked: false, outside_budget: true });
  });
});

describe('usual breakfasts and lunchboxes (extra)', () => {
  const people = familyOfFive;
  const inputs = (entries: ListInputs['entries'], over: Partial<ListInputs> = {}): ListInputs =>
    base({ entries, people, staples: [], locationId: null, ...over });
  const lunchLine = (canonical: string, amount: number, role: ScaledLine['role'], source = 'Son’s lunchbox'): ScaledLine => ({
    canonical, qty: { amount, kind: 'count', base: 'each' }, role, sources: [source],
  });

  it('adds breakfast and lunchbox foods to the same row as a dinner’s, rounded once', () => {
    const extra = [lunchLine('yellow onion', 3, 'produce')];
    const withExtra = buildList({ ...inputs([{ meal: tacos, servings: null }]), extra });
    const without = buildList(inputs([{ meal: tacos, servings: null }]));
    expect(withExtra.items).toHaveLength(without.items.length);
    expect(byKey(withExtra, 'yellow onion').qty.amount).toBe(Math.ceil(0.95 + 3));
    expect(byKey(withExtra, 'yellow onion').sources).toEqual(['Chicken tacos', 'Son’s lunchbox']);
  });
  it('lists a food only a lunchbox needs, in its category’s store', () => {
    const extra = [lunchLine('granola bars', 5, 'pantry')];
    const got = buildList({ ...inputs([]), extra, categoryStore: { pantry: 'costco' } });
    expect(got.items.map((i) => [i.key, i.store])).toEqual([['granola bars', 'costco']]);
  });
  it('opens a list cached before this release', () => {
    const old = inputs([{ meal: tacos, servings: null }]);
    expect('extra' in old).toBe(false);
    expect(() => buildList(old)).not.toThrow();
    expect(buildList(old)).toEqual(buildList({ ...old, extra: [] }));
  });
  const applePrice: PriceRow = { canonical: 'apples', store: 'safeway', kind: 'count', centsPerBase: 80, source: 'ai' };
  const apples = (over: Partial<ListInputs> = {}): ListInputs => ({
    ...inputs([]), extra: [lunchLine('apples', 5, 'produce')], safeway: true,
    itemStores: [['apples', 'safeway']], prices: [applePrice], ...over,
  });
  it('a lunchbox food moved to Safeway is marked as an estimate like a dinner’s', () => {
    const b = buildList(apples());
    expect(byKey(b, 'apples').store).toBe('safeway');
    expect(byKey(b, 'apples').estimateCents).toBe(400);
    expect(safewayCounted(b.items)).toBe(1);
  });
  it('a use-it-up food covers the lunchbox row: have it, using it, not in the total', () => {
    const b = buildList(apples({ useUp: ['apples'] }));
    expect(byKey(b, 'apples').haveIt).toBe(true);
    expect(byKey(b, 'apples').usingUp).toEqual(['apples']);
    expect(listTotals(b.items).totalCents).toBe(0);
    expect(safewayCounted(b.items)).toBe(0);
  });
  it('"I have it" on a lunchbox row takes it out of the total', () => {
    const b = buildList(apples({ itemState: { apples: flags({ have_it: true }) } }));
    expect(listTotals(b.items).totalCents).toBe(0);
  });
  it('names where a line came from', () => {
    const breakfast: Basic = { id: 'b', slot: 'breakfast', personId: null, days: [], picks: [] };
    const sonBox: Basic = { id: 's', slot: 'lunch', personId: 'son', days: [], picks: [] };
    const d4Box: Basic = { id: 'd', slot: 'lunch', personId: 'daughter-4', days: [], picks: [] };
    expect(sourceName(breakfast, null, familyOfFive)).toBe('Breakfasts');
    expect(sourceName(sonBox, familyOfFive[2], familyOfFive)).toBe('Son’s lunchbox');
    expect(sourceName(d4Box, familyOfFive[4], familyOfFive)).toBe('Daughter (4)’s lunchbox');
  });
});
