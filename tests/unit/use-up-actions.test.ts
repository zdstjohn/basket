import { describe, expect, it } from 'vitest';
import type { MealRow, WeekMeal } from '@/lib/db/rows';
import type { Day } from '@/lib/domain/weeks';
import { addFood, planDinner, removeFood } from '@/lib/use-up/actions';
import { USE_UP_COPY } from '@/lib/use-up/words';
import { stub, type Op } from '../helpers/sb-stub';

const H = 'house-1';
const W = 'week-1';
const twelve = ['zucchini', 'brie', 'spinach', 'kale', 'leeks', 'basil', 'mint', 'dill', 'chard', 'okra', 'figs', 'plums'];

describe('addFood', () => {
  it('nothing typed → nothing said, nothing sent', async () => {
    const { sb, ops } = stub();
    expect(await addFood(sb, { householdId: H, weekId: W, foods: ['zucchini'], typed: '  ', offline: false })).toEqual({ say: null, foods: ['zucchini'] });
    expect(ops).toHaveLength(0);
  });
  it('a repeat here → repeat, nothing sent', async () => {
    const { sb, ops } = stub();
    expect(await addFood(sb, { householdId: H, weekId: W, foods: ['zucchini'], typed: 'Zucchini', offline: false })).toEqual({
      say: USE_UP_COPY.repeat, foods: ['zucchini'],
    });
    expect(ops).toHaveLength(0);
  });
  it('a repeat the other phone saved (23505) → repeat', async () => {
    const { sb } = stub(() => ({ error: { code: '23505', message: 'duplicate key' } }));
    expect(await addFood(sb, { householdId: H, weekId: W, foods: [], typed: 'zucchini', offline: false })).toEqual({ say: USE_UP_COPY.repeat, foods: [] });
  });
  it('12 here → full, nothing sent', async () => {
    const { sb, ops } = stub();
    expect(await addFood(sb, { householdId: H, weekId: W, foods: twelve, typed: 'pears', offline: false })).toEqual({ say: USE_UP_COPY.full, foods: twelve });
    expect(ops).toHaveLength(0);
  });
  it('12 on the server (use_up_full) → full', async () => {
    const { sb } = stub(() => ({ error: { code: '23514', message: 'use_up_full' } }));
    expect(await addFood(sb, { householdId: H, weekId: W, foods: ['zucchini'], typed: 'pears', offline: false })).toEqual({
      say: USE_UP_COPY.full, foods: ['zucchini'],
    });
  });
  it('offline → offline, nothing sent', async () => {
    const { sb, ops } = stub();
    expect(await addFood(sb, { householdId: H, weekId: W, foods: [], typed: 'zucchini', offline: true })).toEqual({ say: USE_UP_COPY.offline, foods: [] });
    expect(ops).toHaveLength(0);
  });
  it('the insert fails → failed, foods unchanged', async () => {
    const { sb } = stub(() => ({ error: { code: '42501', message: 'permission denied' } }));
    expect(await addFood(sb, { householdId: H, weekId: W, foods: ['brie'], typed: 'zucchini', offline: false })).toEqual({ say: USE_UP_COPY.failed, foods: ['brie'] });
  });
  it('an insert that saved no row → failed', async () => {
    const { sb } = stub(() => ({ data: [] }));
    expect(await addFood(sb, { householdId: H, weekId: W, foods: [], typed: 'zucchini', offline: false })).toEqual({ say: USE_UP_COPY.failed, foods: [] });
  });
  it('the insert works → the food joins, cleaned', async () => {
    const { sb, ops } = stub(() => ({ data: [{ id: 'u1' }] }));
    expect(await addFood(sb, { householdId: H, weekId: W, foods: ['brie'], typed: '  Zucchini ', offline: false })).toEqual({ say: null, foods: ['brie', 'zucchini'] });
    expect(ops).toHaveLength(1);
    expect(ops[0].payload).toEqual({ household_id: H, week_id: W, food: 'zucchini' });
  });
});

describe('removeFood', () => {
  it('works → the food leaves', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'zucchini' }] } : undefined));
    expect(await removeFood(sb, { weekId: W, foods: ['brie', 'zucchini'], food: 'zucchini', offline: false })).toEqual({ say: null, foods: ['brie'] });
    expect(ops[0].verb).toBe('delete');
    expect(ops[0].filters).toContainEqual(['in', 'food', ['zucchini']]);
  });
  it('works at 12 foods', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'plums' }] } : undefined));
    const r = await removeFood(sb, { weekId: W, foods: twelve, food: 'plums', offline: false });
    expect(r).toEqual({ say: null, foods: twelve.slice(0, 11) });
  });
  it('a delete that fails → failed, foods unchanged', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    expect(await removeFood(sb, { weekId: W, foods: ['brie', 'zucchini'], food: 'zucchini', offline: false })).toEqual({
      say: USE_UP_COPY.failed, foods: ['brie', 'zucchini'],
    });
  });
  it('a delete that left the food there → failed', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [{ food: 'zucchini' }] }));
    expect(await removeFood(sb, { weekId: W, foods: ['zucchini'], food: 'zucchini', offline: false })).toEqual({ say: USE_UP_COPY.failed, foods: ['zucchini'] });
  });
  it('offline → offline, nothing sent', async () => {
    const { sb, ops } = stub();
    expect(await removeFood(sb, { weekId: W, foods: ['zucchini'], food: 'zucchini', offline: true })).toEqual({ say: USE_UP_COPY.offline, foods: ['zucchini'] });
    expect(ops).toHaveLength(0);
  });
});

const DAYS: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const week = { id: W, week_start: '2026-11-29' }; // a Sunday
const TZ = 'America/Los_Angeles';
const at = (local: string) => new Date(`${local}-08:00`); // Pacific standard time
const night = (day: Day): WeekMeal => ({ id: `wm-${day}`, day, slot: 'dinner', meal_id: 'm0' }) as unknown as WeekMeal;
const row = (foods: string[] = ['zucchini']): MealRow =>
  ({
    id: 'm1', household_id: H, name: 'Ratatouille', base_servings: 4,
    ingredients: foods.map((canonical) => ({ canonical, amount: 1, unit: 'each', role: 'produce' })),
    veg_swap: null, everyone_vegetarian: true, is_favorite: true, person_changes: [], source_url: null, times_planned: 1,
  }) as unknown as MealRow;

function world(o: { meal: MealRow; allergies?: string[] }) {
  return stub((op: Op) => {
    if (op.table === 'meals' && op.verb === 'select') return { data: [o.meal] };
    if (op.table === 'people') {
      return { data: [{ id: 'p-d', household_id: H, name: 'Daughter', age: 6, diet: 'none', appetite: 0.6, dislikes: [], allergies: o.allergies ?? [] }] };
    }
    if (op.table === 'week_meals' && op.verb === 'upsert') {
      const day = (op.payload as { day: string }[])[0].day;
      return { data: [{ id: 'wm1', day, meal_id: 'm1' }] };
    }
    return undefined;
  });
}
const plan = { householdId: H, week, days: DAYS, slot: 'dinner', timeZone: TZ, offline: false };
const upserts = (ops: Op[]) => ops.filter((o) => o.table === 'week_meals' && o.verb === 'upsert');

describe('planDinner', () => {
  it('offline → offline, nothing sent', async () => {
    const { sb, ops } = world({ meal: row() });
    expect(await planDinner(sb, { ...plan, weekMeals: [], row: row(), offline: true, now: at('2026-12-01T12:00:00') })).toEqual({ say: USE_UP_COPY.offline });
    expect(ops).toHaveLength(0);
  });
  it('a full week → fullWeek, nothing sent', async () => {
    const { sb, ops } = world({ meal: row() });
    const r = await planDinner(sb, { ...plan, weekMeals: DAYS.map(night), row: row(), now: at('2026-11-29T12:00:00') });
    expect(r).toEqual({ say: USE_UP_COPY.fullWeek });
    expect(ops).toHaveLength(0);
  });
  it('every open night behind us → noNightsLeft, nothing sent', async () => {
    const { sb, ops } = world({ meal: row() });
    // Saturday noon: Saturday is planned, Sunday to Friday are open but behind us.
    const r = await planDinner(sb, { ...plan, weekMeals: [night('sat')], row: row(), now: at('2026-12-05T12:00:00') });
    expect(r).toEqual({ say: USE_UP_COPY.noNightsLeft });
    expect(ops).toHaveLength(0);
  });
  it('adds to the next open night and says so', async () => {
    const { sb, ops } = world({ meal: row() });
    const r = await planDinner(sb, { ...plan, weekMeals: [night('tue')], row: row(), now: at('2026-12-01T12:00:00') });
    expect(r).toEqual({ say: 'Added Ratatouille to Wednesday.' });
    expect((upserts(ops)[0].payload as { day: string }[])[0].day).toBe('wed');
  });
  it('a warning → { warn }, nothing written', async () => {
    const meal = row(['zucchini', 'brie']);
    const { sb, ops } = world({ meal, allergies: ['brie'] });
    const r = await planDinner(sb, { ...plan, weekMeals: [], row: meal, now: at('2026-12-01T12:00:00') });
    expect('warn' in r).toBe(true);
    if (!('warn' in r)) return;
    expect(r.warn.name).toBe('Ratatouille');
    expect(r.warn.flags.map((f) => f.food)).toEqual(['brie']);
    expect(r.warn.people.map((p) => p.id)).toEqual(['p-d']);
    expect(r.warn.key).not.toBe('');
    expect(upserts(ops)).toHaveLength(0);

    const again = world({ meal, allergies: ['brie'] });
    const added = await planDinner(again.sb, { ...plan, weekMeals: [], row: meal, now: at('2026-12-01T12:00:00'), acknowledged: r.warn.key });
    expect(added).toEqual({ say: 'Added Ratatouille to Tuesday.' });
  });
  it('a screen left open past midnight → the next night, never the one that passed', async () => {
    const { sb, ops } = world({ meal: row() });
    // Opened Sunday evening with Sunday open; tapped at 00:30 Monday.
    const r = await planDinner(sb, { ...plan, weekMeals: [], row: row(), now: at('2026-11-30T00:30:00') });
    expect(r).toEqual({ say: 'Added Ratatouille to Monday.' });
    expect((upserts(ops)[0].payload as { day: string }[])[0].day).toBe('mon');
  });
  it('a failed read → failed', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    expect(await planDinner(sb, { ...plan, weekMeals: [], row: row(), now: at('2026-12-01T12:00:00') })).toEqual({ say: USE_UP_COPY.failed });
  });
  it('a failed write → failed', async () => {
    const meal = row();
    const { sb } = stub((op) => {
      if (op.table === 'meals') return { data: [meal] };
      if (op.table === 'people') return { data: [] };
      return { error: { message: 'boom' } };
    });
    expect(await planDinner(sb, { ...plan, weekMeals: [], row: meal, now: at('2026-12-01T12:00:00') })).toEqual({ say: USE_UP_COPY.failed });
  });
  it('a dinner deleted meanwhile → gone', async () => {
    const { sb } = stub((op) => (op.table === 'meals' ? { data: [] } : op.table === 'people' ? { data: [] } : undefined));
    expect(await planDinner(sb, { ...plan, weekMeals: [], row: row(), now: at('2026-12-01T12:00:00') })).toEqual({ say: USE_UP_COPY.gone });
  });
});
