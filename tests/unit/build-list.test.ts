import { describe, expect, it } from 'vitest';
import { familyOfFive } from '@/lib/fixtures/household';
import { soup } from '@/lib/fixtures/soup';
import type { Meal, PersonChange } from '@/lib/domain/types';
import { listTotals } from '@/lib/domain/list';
import type { Candidate } from '@/lib/domain/packages';
import { parseSize } from '@/lib/kroger/size';
import type { ItemState } from '@/lib/db/queries/list';
import type { Choice, MatchRow } from '@/lib/list/matches';
import type { PriceRow } from '@/lib/list/prices';
import { buildList, type ListInputs } from '@/lib/useWeekList';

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
