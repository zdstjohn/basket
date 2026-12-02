import { describe, expect, it } from 'vitest';
import type { ItemState } from '@/lib/db/queries/list';
import type { MealRow } from '@/lib/db/rows';
import { listTotals } from '@/lib/domain/list';
import type { Candidate } from '@/lib/domain/packages';
import { scoreNight, type PlanCandidate, type PlanInput } from '@/lib/domain/plan';
import type { IngredientLine, Meal, Role } from '@/lib/domain/types';
import { daysOfWeek } from '@/lib/domain/weeks';
import { familyOfFive } from '@/lib/fixtures/household';
import { PLAN_MEALS } from '@/lib/fixtures/plan';
import { parseSize } from '@/lib/kroger/size';
import { weekEntries } from '@/lib/list/entries';
import type { MatchRow } from '@/lib/list/matches';
import { costFn, extraCost, foodsToPrice, organicFor, weekCost } from '@/lib/plan/cost';
import { buildList, type ListInputs } from '@/lib/useWeekList';
import { tacosRow, wm } from './leftover-fixtures';

const LOC = '70100023';
const NOW = Date.parse('2026-12-01T12:00:00Z');
const HOUR = 3_600_000;
const flags = (o: Partial<ItemState> = {}): ItemState => ({ have_it: false, checked: false, outside_budget: false, ...o });

let upc = 0;
const cand = (sizeText: string, regularCents: number, over: Partial<Candidate> = {}): Candidate => ({
  upc: String(++upc).padStart(13, '0'),
  name: 'Product',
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
  fetchedAt: new Date(NOW - HOUR).toISOString(),
  ...over,
});
const line = (canonical: string, amount: number, unit: string, role: Role): IngredientLine => ({ canonical, amount, unit, role });
const meal = (id: string, ingredients: IngredientLine[]): Meal => ({
  id, name: id, baseServings: 4, ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: true,
});

const base = (over: Partial<ListInputs> = {}): ListInputs => ({
  entries: [],
  people: familyOfFive,
  staples: [line('milk', 1, 'gallon', 'dairy')],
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

const MATCHES = [
  match('milk', [cand('1 gallon', 399)]),
  match('cilantro', [cand('2 oz', 149)]),
  match('lime', [cand('each', 50)]),
  match('avocado', [cand('each', 125)]),
  match('boneless chicken thighs', [cand('1 lb', 399, { soldBy: 'WEIGHT' })]),
  match('corn tortillas', [cand('10 ct', 250)]),
  match('yellow onion', [cand('each', 89)]),
  match('black beans', [cand('15 oz', 125)]),
];
const salsa = meal('salsa-night', [line('cilantro', 0.5, 'oz', 'produce'), line('lime', 2, 'each', 'produce')]);
const guac = meal('guac-night', [line('cilantro', 0.5, 'oz', 'produce'), line('avocado', 2, 'each', 'produce')]);
const total = (raw: ListInputs): number => listTotals(buildList(raw).items).totalCents;

describe('weekCost', () => {
  it('with no dinners added it is the list total', () => {
    const raw = base({ entries: [{ meal: salsa, servings: null }], matches: MATCHES });
    expect(weekCost(raw, []).cents).toBe(total(raw));
    expect(weekCost(raw, []).cents).toBeGreaterThan(0);
  });

  it("a dinner that also needs the week's cilantro adds no second bunch", () => {
    const raw = base({ entries: [{ meal: salsa, servings: null }], matches: MATCHES });
    const before = buildList(raw).items.find((i) => i.key === 'cilantro')!;
    const after = buildList({ ...raw, entries: [...raw.entries, { meal: guac, servings: null }] }).items;
    expect(before.estimateCents).toBe(149);
    expect(after.find((i) => i.key === 'cilantro')!.estimateCents).toBe(149);
    const avocado = after.find((i) => i.key === 'avocado')!.estimateCents!;
    expect(avocado).toBe(250);
    expect(weekCost(raw, [guac]).cents - weekCost(raw, []).cents).toBe(avocado);
  });

  it('an unmatched food is unpriced; a have-it food adds nothing', () => {
    const raw = base({ matches: MATCHES, itemState: { avocado: flags({ have_it: true }) } });
    const saffron = meal('saffron-night', [line('saffron', 1, 'g', 'pantry')]);
    expect(weekCost(raw, [saffron]).unpriced.has('saffron')).toBe(true);
    const avo = meal('avo-night', [line('avocado', 2, 'each', 'produce')]);
    const got = weekCost(raw, [avo]);
    expect(got.cents).toBe(weekCost(raw, []).cents);
    expect(got.unpriced.has('avocado')).toBe(false);
  });

  it("an unpriced food written the meal's own way gives no amount, not too low a one", () => {
    // The list keys foods as "saffron"; the scorer compares the meal's own "Saffron Threads " spelling.
    const raw = base({ matches: MATCHES });
    const paella = meal('paella', [line('Saffron Threads ', 1, 'g', 'pantry'), line('lime', 2, 'each', 'produce')]);
    const got = weekCost(raw, [paella]);
    expect(got.unpriced.has('saffron threads')).toBe(true);
    expect(got.unpriced.has('Saffron Threads ')).toBe(true);
    const c: PlanCandidate = {
      meal: paella, sourceUrl: null, regular: false, quick: null, minutes: null, foods: ['lime'], isNew: false, loved: 0,
    };
    const input: PlanInput = {
      days: daysOfWeek('sun'), open: ['mon'], fixed: [], busy: [], pool: [c], people: familyOfFive, verdicts: [], dinners: [],
      today: '2026-11-29', budget: { targetCents: 100_000, cushionCents: 0 }, cost: costFn(raw),
      fresh: [], newCount: 0, rejected: {}, leftOpen: [],
    };
    expect(scoreNight(c, 'mon', new Map(), input).some((p) => p.key === 'cost')).toBe(false);
  });

  it('a doubled night costs exactly what /list costs for it, and its leftovers night adds nothing', () => {
    const rows = new Map<string, MealRow>([[tacosRow.id, tacosRow]]);
    const doubled = base({
      matches: MATCHES,
      entries: weekEntries([wm('c', 'mon', tacosRow.id, { servings_override: 10 }), wm('l', 'tue', tacosRow.id, { leftover_of: 'c' })], rows),
    });
    const plain = base({ matches: MATCHES, entries: weekEntries([wm('c', 'mon', tacosRow.id)], rows) });
    expect(doubled.entries).toHaveLength(1);
    expect(weekCost(doubled, []).cents).toBe(total(doubled));
    expect(weekCost(doubled, []).cents).toBeGreaterThan(weekCost(plain, []).cents);
    expect(weekCost(doubled, [guac]).cents).toBe(total({ ...doubled, entries: [...doubled.entries, { meal: guac, servings: null }] }));
  });
});

describe('costFn', () => {
  it('gives the same answer for the same meals in another order, building the list once', () => {
    let calls = 0;
    const build: typeof buildList = (raw) => {
      calls++;
      return buildList(raw);
    };
    const raw = base({ matches: MATCHES });
    const cost = costFn(raw, build);
    const a = cost([salsa, guac]);
    const b = cost([guac, salsa]);
    expect(b).toBe(a);
    expect(a.cents).toBe(weekCost(raw, [salsa, guac]).cents);
    expect(calls).toBe(1);
  });

  it('a new raw is a new function', () => {
    const raw = base({ matches: MATCHES });
    const priced = costFn(raw)([guac]).cents;
    expect(costFn({ ...raw, itemState: { avocado: flags({ have_it: true }) } })([guac]).cents).toBeLessThan(priced);
  });
});

describe('foodsToPrice', () => {
  const fruit = meal('fruit', [
    line('apple', 1, 'each', 'produce'),
    line('banana', 1, 'each', 'produce'),
    line('cherry', 1, 'each', 'produce'),
    line('date', 1, 'each', 'produce'),
    line('rice', 1, 'cup', 'pantry'),
  ]);
  const rows = [
    match('banana', [], { fetchedAt: new Date(NOW - 25 * HOUR).toISOString() }),
    match('cherry', [], { term: 'sour cherries' }),
    match('date', []),
    match('rice', []),
  ];

  it('no store: nothing', () => {
    expect(foodsToPrice(base({ locationId: null, matches: rows }), [fruit], NOW)).toEqual({ foods: [], organic: new Set() });
  });

  it('with a store: a missing, a day-old or an other-words search is due; a fresh one is not', () => {
    const got = foodsToPrice(base({ matches: rows }), [fruit], NOW);
    expect(got.foods).toEqual(['apple', 'banana', 'cherry']);
    expect(got.organic.size).toBe(0);
  });

  it("the week's own foods are not this lookup's", () => {
    expect(foodsToPrice(base({ matches: rows }), [fruit], NOW).foods).not.toContain('milk');
  });

  it('with Prefer organic, a produce search made without the organic words is due, and the food is in the set', () => {
    const got = foodsToPrice(base({ matches: rows, preferOrganic: true }), [fruit], NOW);
    expect(got.foods).toEqual(['apple', 'banana', 'cherry', 'date']);
    expect(got.organic.has('date')).toBe(true);
    expect(got.organic.has('rice')).toBe(false);
    expect(got.organic).toEqual(organicFor(base({ matches: rows, preferOrganic: true }), [fruit]));
  });

  it('organicFor is empty with the switch off', () => {
    expect(organicFor(base({ matches: rows }), [fruit]).size).toBe(0);
  });
});

describe('timing', () => {
  it('one weekCost on seven dinners, staples, product mode', () => {
    const seven = PLAN_MEALS.slice(0, 7);
    const foods = new Set(buildList(base({ entries: seven.map((m) => ({ meal: m, servings: null })) })).items.map((i) => i.canonical));
    const raw = base({
      matches: [...foods].map((f) => match(f, [cand('16 oz', 299), cand('each', 199), cand('2 lb', 549)])),
      staples: [line('milk', 1, 'gallon', 'dairy'), line('eggs', 12, 'each', 'dairy'), line('bread', 1, 'each', 'bakery'), line('olive oil', 2, 'tbsp', 'pantry')],
    });
    weekCost(raw, seven); // warm up
    const runs = 50;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) weekCost(raw, seven);
    const ms = (performance.now() - t0) / runs;
    expect(Number.isFinite(ms)).toBe(true);
  });
});

describe('the usual breakfasts and lunchboxes in the budget', () => {
  const lunchbox: ListInputs['extra'] = [{ canonical: 'granola bars', qty: { amount: 5, kind: 'count', base: 'each' }, role: 'pantry', sources: ['Son’s lunchbox'] }];
  const withBars = (extra?: ListInputs['extra']): ListInputs =>
    base({ entries: [{ meal: salsa, servings: null }], matches: [...MATCHES, match('granola bars', [cand('5 ct', 300)])], extra });
  it('weekCost includes the usuals', () => {
    const cents = weekCost(withBars(lunchbox), []).cents - weekCost(withBars(), []).cents;
    expect(cents).toBe(300);
  });
  it('extraCost is exactly what they add; 0 with none', () => {
    expect(extraCost(withBars(lunchbox))).toBe(300);
    expect(extraCost(withBars())).toBe(0);
    expect(extraCost(withBars([]))).toBe(0);
  });
});
