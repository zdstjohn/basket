import { describe, expect, it, vi } from 'vitest';
import { AddUnfinishedError, addWeekMeals } from '@/lib/db/queries/plan';
import type { MealRow, WeekMeal } from '@/lib/db/rows';
import type { Flag } from '@/lib/domain/flags';
import type { Day } from '@/lib/domain/weeks';
import type { Person } from '@/lib/domain/types';
import { addToNextNight, flagsKey, nextOpen } from '@/lib/use-up/add';
import { stub, type Op } from '../helpers/sb-stub';

// addWeekMeals stays real; one case makes it throw an AddUnfinishedError that the real one cannot for a single night.
vi.mock('@/lib/db/queries/plan', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/lib/db/queries/plan')>();
  return { ...mod, addWeekMeals: vi.fn(mod.addWeekMeals) };
});

const DAYS: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const START = '2026-11-29'; // a Sunday
const H = 'house-1';
const W = 'week-1';

const night = (day: Day, slot = 'dinner'): WeekMeal => ({ id: `wm-${day}`, day, slot, meal_id: 'm0' }) as unknown as WeekMeal;

describe('nextOpen', () => {
  it('today Sunday with Sunday planned → Monday', () => {
    expect(nextOpen({ days: DAYS, weekStart: START, today: '2026-11-29', weekMeals: [night('sun')], slot: 'dinner' })).toBe('mon');
  });
  it('today moved on to Monday with Sunday open → Monday, never Sunday', () => {
    expect(nextOpen({ days: DAYS, weekStart: START, today: '2026-11-30', weekMeals: [], slot: 'dinner' })).toBe('mon');
  });
  it('a night planned in another slot is still open', () => {
    expect(nextOpen({ days: DAYS, weekStart: START, today: '2026-11-29', weekMeals: [night('sun', 'lunch')], slot: 'dinner' })).toBe('sun');
  });
  it('the last night of the week passed → null', () => {
    expect(nextOpen({ days: DAYS, weekStart: START, today: '2026-12-06', weekMeals: [], slot: 'dinner' })).toBeNull();
  });
});

const person = (id: string, name: string, allergies: string[] = []): Person => ({
  id, name, age: 30, diet: 'none', appetite: 1, dislikes: [], allergies,
});
const daughter = person('p-d', 'Daughter', ['brie']);
const son = person('p-s', 'Son', ['zucchini']);
const flag = (food: string, people: Person[], found: string[]): Flag => ({ kind: 'allergy', food, found, often: false, people });

describe('flagsKey', () => {
  it('the same flags in another order give the same key', () => {
    const a = [flag('brie', [daughter, son], ['brie', 'triple-cream brie']), flag('zucchini', [son], ['zucchini'])];
    const b = [flag('zucchini', [son], ['zucchini']), flag('brie', [son, daughter], ['triple-cream brie', 'brie'])];
    expect(flagsKey(a)).toBe(flagsKey(b));
    expect(flagsKey(a)).not.toBe('');
  });
  it('a second allergy gives a different key', () => {
    const one = [flag('brie', [daughter], ['brie'])];
    expect(flagsKey([...one, flag('zucchini', [son], ['zucchini'])])).not.toBe(flagsKey(one));
  });
  it('another person with the same allergy gives a different key', () => {
    expect(flagsKey([flag('brie', [daughter, son], ['brie'])])).not.toBe(flagsKey([flag('brie', [daughter], ['brie'])]));
  });
  it('none → ""', () => {
    expect(flagsKey([])).toBe('');
  });
});

/** A people row as the database gives it. */
const personRow = (p: Person) => ({
  id: p.id, household_id: H, name: p.name, age: p.age, diet: p.diet, appetite: p.appetite, dislikes: p.dislikes, allergies: p.allergies ?? [],
});
/** A meals row as the database gives it. */
const mealRow = (foods: string[]): MealRow =>
  ({
    id: 'm1',
    household_id: H,
    name: 'Ratatouille with brie',
    base_servings: 4,
    ingredients: foods.map((canonical) => ({ canonical, amount: 1, unit: 'each', role: 'produce' })),
    veg_swap: null,
    everyone_vegetarian: true,
    is_favorite: true,
    person_changes: [],
    source_url: null,
    times_planned: 1,
  }) as unknown as MealRow;

interface World {
  meal?: MealRow | null;
  people?: Person[];
  /** What the insert gives back: the night itself (added) or nothing (the night was held). */
  inserted?: boolean;
  /** The row on the night when the insert gave nothing back. */
  held?: { meal_id: string; servings_override: number | null; leftover_of: string | null };
  readError?: string;
}
function world(day: Day, w: World = {}) {
  return stub((op: Op) => {
    if (op.table === 'meals' && op.verb === 'select') {
      if (w.readError) return { error: { message: w.readError } };
      return { data: w.meal === null ? [] : [w.meal ?? mealRow(['zucchini', 'eggplant'])] };
    }
    if (op.table === 'people') return { data: (w.people ?? []).map(personRow) };
    if (op.table === 'week_meals' && op.verb === 'upsert') return { data: w.inserted === false ? [] : [{ id: 'wm1', day, meal_id: 'm1' }] };
    if (op.table === 'week_meals' && op.verb === 'select') return { data: w.held ? [{ id: 'wm9', day, ...w.held }] : [] };
    return undefined;
  });
}
const base = { householdId: H, weekId: W, weekStart: START, today: '2026-12-01', slot: 'dinner', mealId: 'm1' } as const;
const writes = (ops: Op[]) => ops.filter((o) => o.table === 'week_meals' && o.verb !== 'select');

describe('addToNextNight', () => {
  it('adds the dinner to the night', async () => {
    const { sb, ops } = world('thu');
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'added' });
    const w = writes(ops);
    expect(w).toHaveLength(1);
    expect(w[0].payload).toEqual([
      { household_id: H, week_id: W, day: 'thu', slot: 'dinner', meal_id: 'm1', servings_override: null, leftover_of: null },
    ]);
  });
  it('a night held by another dinner (skipped) → taken', async () => {
    const { sb } = world('thu', { inserted: false, held: { meal_id: 'other', servings_override: null, leftover_of: null } });
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'taken' });
  });
  it('the night already holds this dinner → already', async () => {
    const { sb } = world('thu', { inserted: false, held: { meal_id: 'm1', servings_override: null, leftover_of: null } });
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'already' });
  });
  it('a night before today → passed, and nothing is read or written', async () => {
    const { sb, ops } = world('mon');
    expect(await addToNextNight(sb, { ...base, day: 'mon' })).toEqual({ outcome: 'passed' });
    expect(ops).toHaveLength(0);
  });
  it('tonight is not passed', async () => {
    const { sb } = world('tue');
    expect(await addToNextNight(sb, { ...base, day: 'tue' })).toEqual({ outcome: 'added' });
  });
  it('no meal row → gone, nothing written', async () => {
    const { sb, ops } = world('thu', { meal: null });
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'gone' });
    expect(writes(ops)).toHaveLength(0);
  });
  it('reads the meal and the people fresh', async () => {
    const { sb, ops } = world('thu');
    await addToNextNight(sb, { ...base, day: 'thu' });
    const meals = ops.find((o) => o.table === 'meals' && o.verb === 'select')!;
    expect(meals.filters).toContainEqual(['in', 'id', ['m1']]);
    const people = ops.find((o) => o.table === 'people')!;
    expect(people.filters).toContainEqual(['eq', 'household_id', H]);
  });

  const brie = mealRow(['zucchini', 'brie']);
  it('the fresh meal lists brie and Daughter is allergic to brie → warn with the key, nothing written', async () => {
    const { sb, ops } = world('thu', { meal: brie, people: [daughter, person('p-m', 'Mom')] });
    const r = await addToNextNight(sb, { ...base, day: 'thu' });
    expect(r.outcome).toBe('warn');
    if (r.outcome !== 'warn') return;
    expect(r.flags.map((f) => f.food)).toEqual(['brie']);
    expect(r.flags.every((f) => f.kind === 'allergy')).toBe(true);
    expect(r.people.map((p) => p.id)).toEqual(['p-d', 'p-m']);
    expect(r.key).toBe(flagsKey(r.flags));
    expect(r.key).not.toBe('');
    expect(writes(ops)).toHaveLength(0);
  });
  it('a won’t-eat food alone never warns', async () => {
    const picky = { ...person('p-s', 'Son'), dislikes: ['brie'] };
    const { sb } = world('thu', { meal: brie, people: [picky] });
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'added' });
  });
  it('the same, with that key acknowledged → added', async () => {
    const first = world('thu', { meal: brie, people: [daughter] });
    const warned = await addToNextNight(first.sb, { ...base, day: 'thu' });
    if (warned.outcome !== 'warn') throw new Error('expected a warning');
    const { sb, ops } = world('thu', { meal: brie, people: [daughter] });
    expect(await addToNextNight(sb, { ...base, day: 'thu', acknowledged: warned.key })).toEqual({ outcome: 'added' });
    expect(writes(ops)).toHaveLength(1);
  });
  it('acknowledging an older, smaller warning (one allergy, now two) → warns again, nothing written', async () => {
    const first = world('thu', { meal: brie, people: [daughter] });
    const old = await addToNextNight(first.sb, { ...base, day: 'thu' });
    if (old.outcome !== 'warn') throw new Error('expected a warning');
    const { sb, ops } = world('thu', { meal: brie, people: [daughter, son] });
    const r = await addToNextNight(sb, { ...base, day: 'thu', acknowledged: old.key });
    expect(r.outcome).toBe('warn');
    if (r.outcome !== 'warn') return;
    expect(r.flags.map((f) => f.food).sort()).toEqual(['brie', 'zucchini']);
    expect(r.key).not.toBe(old.key);
    expect(writes(ops)).toHaveLength(0);
  });
  it('an AddUnfinishedError holding the row → added', async () => {
    vi.mocked(addWeekMeals).mockRejectedValueOnce(
      new AddUnfinishedError('read failed', { added: [{ id: 'wm1', day: 'thu', mealId: 'm1' }], skipped: [], alreadyPlanned: [] }),
    );
    const { sb } = world('thu');
    expect(await addToNextNight(sb, { ...base, day: 'thu' })).toEqual({ outcome: 'added' });
  });
  it('an AddUnfinishedError without the row rethrows', async () => {
    vi.mocked(addWeekMeals).mockRejectedValueOnce(new AddUnfinishedError('A night changed', { added: [], skipped: [], alreadyPlanned: [] }));
    const { sb } = world('thu');
    await expect(addToNextNight(sb, { ...base, day: 'thu' })).rejects.toThrow('A night changed');
  });
  it('a read error rethrows, nothing written', async () => {
    const { sb, ops } = world('thu', { readError: 'boom' });
    await expect(addToNextNight(sb, { ...base, day: 'thu' })).rejects.toThrow('boom');
    expect(writes(ops)).toHaveLength(0);
  });
});
