import { describe, expect, it } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import type { MealRow } from '@/lib/db/rows';
import { planWeek } from '@/lib/domain/plan';
import { daysOfWeek } from '@/lib/domain/weeks';
import type { Meal } from '@/lib/domain/types';
import type { Dinner } from '@/lib/domain/verdicts';
import { jambalaya } from '@/lib/fixtures/plan';
import { tacos } from '@/lib/fixtures/tacos';
import { draftMeal, fixedNights, freshFoods, newCandidate, openNights, planBase, rowCandidate } from '@/lib/plan/inputs';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import { tacosRow, wm } from './leftover-fixtures';

// 2026-11-29 is a Sunday; 2026-11-30 a Monday.
const SUN = daysOfWeek('sun');
const MON = daysOfWeek('mon');
const soupRow = { ...tacosRow, id: 'soup-row', name: 'Soup', source_url: 'https://example.com/soup' } as MealRow;
const rows = new Map<string, MealRow>([[tacosRow.id, tacosRow], [soupRow.id, soupRow]]);

describe('openNights', () => {
  it('a Sunday-start week on Wednesday: Wednesday to Saturday, less the nights with rows', () => {
    const weekMeals = [wm('a', 'mon', tacosRow.id), wm('b', 'thu', tacosRow.id)];
    expect(openNights({ days: SUN, weekStart: '2026-11-29', today: '2026-12-02', weekMeals, slot: 'dinner' }))
      .toEqual(['wed', 'fri', 'sat']);
  });

  it('a Monday-start week on Thursday: Thursday to Sunday', () => {
    expect(openNights({ days: MON, weekStart: '2026-11-30', today: '2026-12-03', weekMeals: [], slot: 'dinner' }))
      .toEqual(['thu', 'fri', 'sat', 'sun']);
  });

  it('today after the week: none', () => {
    expect(openNights({ days: SUN, weekStart: '2026-11-29', today: '2026-12-06', weekMeals: [], slot: 'dinner' })).toEqual([]);
  });

  it('a leftovers row takes its night; a row in another slot does not', () => {
    const weekMeals = [
      wm('c', 'wed', tacosRow.id),
      wm('l', 'thu', tacosRow.id, { leftover_of: 'c' }),
      wm('x', 'fri', tacosRow.id, { slot: 'lunch' }),
    ];
    expect(openNights({ days: SUN, weekStart: '2026-11-29', today: '2026-12-02', weekMeals, slot: 'dinner' }))
      .toEqual(['fri', 'sat']);
  });
});

describe('fixedNights', () => {
  it('a cooked row gives its meal and fresh foods; a leftovers row gives no meal; a missing meal is dropped', () => {
    const weekMeals = [
      wm('c', 'mon', soupRow.id),
      wm('l', 'tue', soupRow.id, { leftover_of: 'c' }),
      wm('m', 'wed', 'gone'),
      wm('x', 'thu', soupRow.id, { slot: 'lunch' }),
    ];
    const fixed = fixedNights(weekMeals, rows, 'dinner');
    expect(fixed.map((f) => f.day)).toEqual(['mon', 'tue']);
    expect(fixed[0].meal?.id).toBe('soup-row');
    expect(fixed[0].sourceUrl).toBe('https://example.com/soup');
    expect(fixed[0].foods).toEqual(['boneless chicken thigh', 'corn tortilla', 'yellow onion']);
    expect(fixed[1]).toEqual({ day: 'tue', meal: null, sourceUrl: null, foods: [] });
  });
});

describe('freshFoods', () => {
  it('keeps the fresh foods of jambalaya and drops the basics and the pantry', () => {
    const meal = {
      ...jambalaya,
      ingredients: [
        ...jambalaya.ingredients,
        { canonical: 'olive oil', amount: 1, unit: 'tbsp', role: 'produce' as const },
        { canonical: 'salt', amount: 1, unit: 'tsp', role: 'produce' as const },
        { canonical: 'Bell Peppers', amount: 1, unit: 'each', role: 'produce' as const },
      ],
    };
    const foods = freshFoods(meal);
    expect(foods).toContain('bell pepper');
    expect(foods).toContain('celery');
    expect(foods).not.toContain('olive oil');
    expect(foods).not.toContain('salt');
    expect(foods).not.toContain('rice');
    expect(foods.filter((f) => f === 'bell pepper')).toHaveLength(1);
  });
});

describe('rowCandidate', () => {
  it('reads the regular flag', () => {
    expect(rowCandidate({ ...tacosRow, is_regular: true }).regular).toBe(true);
    expect(rowCandidate({ ...tacosRow, is_regular: false }).regular).toBe(false);
  });

  it('25 minutes is quick by minutes; no facts is not quick', () => {
    const quick = rowCandidate({ ...tacosRow, total_minutes: 25 });
    expect(quick.quick).toBe('minutes');
    expect(quick.minutes).toBe(25);
    const none = rowCandidate(tacosRow);
    expect(none.quick).toBeNull();
    expect(none.minutes).toBeNull();
    expect(none).toMatchObject({ isNew: false, loved: 0, sourceUrl: null });
    expect(none.foods).toEqual(['boneless chicken thigh', 'corn tortilla', 'yellow onion']);
  });
});

describe('new recipes', () => {
  const draft = {
    name: 'Tacos', baseServings: 4, ingredients: tacos.ingredients, vegSwap: tacos.vegSwap, sourceUrl: null, photo: null,
    personChanges: [], steps: null, totalMinutes: 40, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null,
  } as RecipeDraft;
  const option: RecipeOption = {
    source: 'sites', url: 'https://www.example.com/tacos/', site: 'example.com', title: 'Quick tacos', image: '',
    rating: 4.8, ratingCount: 200, likes: null, totalMinutes: 20, servings: 4, ingredients: [], structured: null, steps: [],
  };

  it('draftMeal keeps the draft and sets nothing else', () => {
    expect(draftMeal(draft, 'x')).toEqual({
      id: 'x', name: 'Tacos', baseServings: 4, ingredients: tacos.ingredients, vegSwap: tacos.vegSwap,
      everyoneVegetarian: false, isFavorite: false, personChanges: [],
    });
  });

  it('newCandidate keys by the link and takes quick from the option and minutes from the draft', () => {
    const c = newCandidate(option, draft);
    expect(c.meal.id).toBe('new:https://example.com/tacos');
    expect(c.sourceUrl).toBe(option.url);
    expect(c.quick).toBe('minutes');
    expect(c.minutes).toBe(40);
    expect(c.loved).toBeGreaterThan(4);
    expect(c).toMatchObject({ isNew: true, regular: false });
  });
});

describe('planBase', () => {
  it('a doubled cooking night and its leftovers are fixed, and its meal is not in the pool', () => {
    const weekMeals = [
      wm('c', 'mon', tacosRow.id, { servings_override: 10 }),
      wm('l', 'tue', tacosRow.id, { leftover_of: 'c' }),
    ];
    const cost = () => ({ cents: 0, unpriced: new Set<string>() });
    const base = planBase({
      days: SUN, weekStart: '2026-11-29', today: '2026-11-29', slot: 'dinner', weekMeals, weekMealRows: rows,
      pool: [tacosRow, soupRow], people: [], verdicts: [], dinners: [], busy: ['wed'],
      budget: { targetCents: 15000, cushionCents: 2000 }, cost,
    });
    expect(base.pool.map((c) => c.meal.id)).toEqual(['soup-row']);
    expect(base.fixed.map((f) => [f.day, f.meal?.id ?? null])).toEqual([['mon', tacosRow.id], ['tue', null]]);
    expect(base.open).toEqual(['sun', 'wed', 'thu', 'fri', 'sat']);
    expect(base.busy).toEqual(['wed']);
    expect(base.cost).toBe(cost);
  });

  it('dinner dates read before the week itself never reshuffle the draft: this week comes from the week alone', () => {
    const o = {
      days: SUN, weekStart: '2026-11-29', today: '2026-11-29', slot: 'dinner', weekMeals: [], weekMealRows: rows,
      pool: [tacosRow, soupRow], people: [], verdicts: [], busy: [],
      budget: { targetCents: 15000, cushionCents: 2000 }, cost: () => ({ cents: 0, unpriced: new Set<string>() }),
    };
    const plan = (b: ReturnType<typeof planBase>) => planWeek({ ...b, fresh: [], newCount: 0, rejected: {}, leftOpen: [] });
    const before = { mealId: tacosRow.id, date: '2026-11-20' } as Dinner;
    const early = planBase({ ...o, dinners: [before, { mealId: tacosRow.id, date: '2026-11-29' } as Dinner, { mealId: soupRow.id, date: '2026-12-05' } as Dinner] });
    expect(early.dinners).toEqual([before]);
    expect(plan(early)).toEqual(plan(planBase({ ...o, dinners: [before] })));
  });

  it('next week is judged from its own first day: every night is open, and a dinner still to come this week counts as had', () => {
    const o = {
      days: SUN, weekStart: '2026-12-06', today: '2026-12-02', slot: 'dinner', weekMeals: [], weekMealRows: rows,
      pool: [tacosRow, soupRow], people: [], verdicts: [], busy: [],
      budget: { targetCents: 15000, cushionCents: 2000 }, cost: () => ({ cents: 0, unpriced: new Set<string>() }),
      dinners: [{ mealId: tacosRow.id, date: '2026-12-04' } as Dinner],
    };
    const base = planBase(o);
    expect(base.open).toEqual(SUN);
    expect(base.today).toBe('2026-12-06');
    const plan = planWeek({ ...base, fresh: [], newCount: 0, rejected: {}, leftOpen: [] });
    expect(JSON.stringify(plan)).not.toContain(tacosRow.id);
    expect(planBase({ ...o, weekStart: '2026-11-29' }).today).toBe('2026-12-02');
  });
});

describe('planBase and use it up', () => {
  const cost = () => ({ cents: 0, unpriced: new Set<string>() });
  const baseWith = (useUp?: string[]) => planBase({
    days: SUN, weekStart: '2026-11-29', today: '2026-11-29', slot: 'dinner', weekMeals: [], weekMealRows: rows,
    pool: [tacosRow], people: [], verdicts: [], dinners: [], busy: [],
    budget: { targetCents: 15000, cushionCents: 2000 }, cost, ...(useUp ? { useUp } : {}),
  });

  it('finds the foods a dinner uses up', () => {
    expect(baseWith(['peppers']).usesUp!(jambalaya)).toEqual(['peppers']);
    expect(baseWith(['peppers', 'zucchini']).usesUp!(jambalaya)).toEqual(['peppers']);
  });

  it('reads the vegetarian swap and a food swapped in for Mom', () => {
    const tofuSwap = { ...jambalaya, vegSwap: { canonical: 'firm tofu', amountPerServing: 0.25, unit: 'block', role: 'veg_protein' as const } };
    expect(baseWith(['tofu']).usesUp!(tofuSwap)).toEqual(['tofu']);
    const momSwap = {
      ...jambalaya,
      personChanges: [{ personId: 'mom', food: 'chicken thighs', action: 'swap' as const, swap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'block', role: 'veg_protein' as const } }],
    };
    expect(baseWith(['tofu']).usesUp!(momSwap)).toEqual(['tofu']);
  });

  it('mid-week: a dinner eaten before today takes no food, and the earliest night from today on gets it', () => {
    const line = (canonical: string, role: 'produce' | 'pantry') => ({ canonical, amount: 1, unit: 'each', role });
    const row = (id: string, name: string, ingredients: ReturnType<typeof line>[]): MealRow =>
      ({ ...tacosRow, id, name, ingredients: ingredients as unknown as MealRow['ingredients'], veg_swap: null, is_favorite: true });
    const bake = row('spinach-bake', 'Spinach bake', [line('spinach', 'produce'), line('quinoa', 'pantry')]);
    const pie = row('spinach-pie', 'Spinach pie', [line('spinach', 'produce'), line('flour', 'pantry')]);
    const salad = row('kale-salad', 'A kale salad', [line('kale', 'produce')]);
    const base = planBase({
      days: SUN, weekStart: '2026-11-29', today: '2026-12-02', slot: 'dinner', weekMeals: [wm('a', 'mon', bake.id)],
      weekMealRows: new Map([[bake.id, bake]]), pool: [bake, pie, salad], people: [], verdicts: [], dinners: [], busy: [],
      budget: { targetCents: 15000, cushionCents: 2000 }, cost, useUp: ['spinach'],
    });
    expect(base.pastNights).toEqual(['sun', 'mon', 'tue']);
    const nights = planWeek({ ...base, fresh: [], newCount: 0, rejected: {}, leftOpen: [] });
    const wed = nights.find((n) => n.day === 'wed');
    expect(wed?.kind === 'draft' && wed.mealId).toBe('spinach-pie');
    expect(wed?.kind === 'draft' && wed.points.find((p) => p.key === 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['spinach'] });
  });

  it('sets no usesUp with no foods, or none given', () => {
    expect(baseWith([]).usesUp).toBeUndefined();
    expect(baseWith().usesUp).toBeUndefined();
  });
});

describe('planBase and what’s on sale', () => {
  const cost = () => ({ cents: 0, unpriced: new Set<string>() });
  const baseWith = (saleFoods?: string[]) => planBase({
    days: SUN, weekStart: '2026-11-29', today: '2026-11-29', slot: 'dinner', weekMeals: [], weekMealRows: rows,
    pool: [tacosRow], people: [], verdicts: [], dinners: [], busy: [],
    budget: { targetCents: 15000, cushionCents: 2000 }, cost, ...(saleFoods ? { saleFoods } : {}),
  });

  it('finds the sale foods a dinner uses', () => {
    expect(baseWith(['chicken thighs']).onSale!(jambalaya)).toEqual(['chicken thighs']);
    expect(baseWith(['chicken thighs', 'milk']).onSale!(jambalaya)).toEqual(['chicken thighs']);
  });

  it('never counts a line that is another food (I1)', () => {
    const curry: Meal = { ...jambalaya, id: 'curry', ingredients: [
      { canonical: 'coconut milk', amount: 1, unit: 'can', role: 'pantry' },
      { canonical: 'sweet potatoes', amount: 2, unit: 'each', role: 'produce' },
      { canonical: 'grape tomatoes', amount: 1, unit: 'pint', role: 'produce' },
    ], vegSwap: null };
    expect(baseWith(['milk', 'potatoes', 'grapes']).onSale!(curry)).toEqual([]);
    expect(baseWith(['coconut milk', 'sweet potatoes', 'tomatoes']).onSale!(curry)).toEqual(['coconut milk', 'sweet potatoes', 'tomatoes']);
  });

  it('sets no onSale with no foods, or none given', () => {
    expect(baseWith([]).onSale).toBeUndefined();
    expect(baseWith().onSale).toBeUndefined();
  });
});
