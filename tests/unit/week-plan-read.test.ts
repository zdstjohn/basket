import { describe, expect, it } from 'vitest';
import { stub } from '../helpers/sb-stub';
import { readWeekPlan, readWeekCount } from '@/lib/db/queries/weeks';

const week = { id: 'w1', household_id: 'h', week_start: '2026-12-14', busy_days: [], days_off: [] };
const meal = { id: 'm1', household_id: 'h', name: 'Tacos', photo_path: null, photo_url: null };
const wm = (id: string, mealRow: unknown) => ({ id, week_id: 'w1', household_id: 'h', meal_id: 'm1', day: 'mon', meals: mealRow });

describe('readWeekPlan (the week, its dinners and their meals in one read; Dec 18 speed pass)', () => {
  it('reads one row, filtered by household and week start, embedding dinners and meals', async () => {
    const { sb, ops } = stub(() => ({ data: { ...week, week_meals: [wm('a', meal), wm('b', meal)] } }));
    const r = await readWeekPlan(sb, 'h', '2026-12-14');
    expect(ops).toHaveLength(1);
    expect(ops[0].table).toBe('weeks');
    expect(ops[0].filters).toEqual(
      expect.arrayContaining([['select', '*, week_meals(*, meals(*), week_sides(id, meal_id, created_at, meals(*)))'], ['eq', 'household_id', 'h'], ['eq', 'week_start', '2026-12-14'], ['maybeSingle']]),
    );
    expect(r?.week).toEqual(week);
    expect(r?.weekMeals.map((m) => m.id)).toEqual(['a', 'b']);
    expect(r?.weekMeals.every((m) => !('meals' in m))).toBe(true);
    expect(r?.meals).toEqual([meal]); // once, though two dinners share it
  });

  it('is null when the week does not exist yet, and an empty week has no dinners', async () => {
    expect(await readWeekPlan(stub(() => ({ data: null })).sb, 'h', '2026-12-14')).toBeNull();
    const r = await readWeekPlan(stub(() => ({ data: { ...week, week_meals: null } })).sb, 'h', '2026-12-14');
    expect(r).toEqual({ week, weekMeals: [], meals: [], sides: [] });
  });

  it('reads the sides of each dinner in the order they were added, and their meals with the rest', async () => {
    const rice = { ...meal, id: 'm2', name: 'Rice' };
    const salad = { ...meal, id: 'm3', name: 'Salad' };
    const row = {
      ...wm('a', meal),
      week_sides: [
        { id: 's2', meal_id: 'm3', created_at: '2026-12-14T02:00:00Z', meals: salad },
        { id: 's1', meal_id: 'm2', created_at: '2026-12-14T01:00:00Z', meals: rice },
      ],
    };
    const r = await readWeekPlan(stub(() => ({ data: { ...week, week_meals: [row] } })).sb, 'h', '2026-12-14');
    expect(r?.sides).toEqual([
      { id: 's1', nightId: 'a', mealId: 'm2' },
      { id: 's2', nightId: 'a', mealId: 'm3' },
    ]);
    expect(r?.meals.map((m) => m.name)).toEqual(['Tacos', 'Rice', 'Salad']);
    expect(r?.weekMeals[0]).not.toHaveProperty('week_sides');
  });

  it('skips a dinner whose meal it cannot see, and throws on an error', async () => {
    const r = await readWeekPlan(stub(() => ({ data: { ...week, week_meals: [wm('a', null)] } })).sb, 'h', '2026-12-14');
    expect(r?.weekMeals).toHaveLength(1);
    expect(r?.meals).toEqual([]);
    await expect(readWeekPlan(stub(() => ({ error: { message: 'boom' } })).sb, 'h', '2026-12-14')).rejects.toThrow('boom');
  });
});

describe('readWeekCount (last week for the Repeat button, counted by the database)', () => {
  it('is the id and number of dinners, or null with no such week', async () => {
    const { sb, ops } = stub(() => ({ data: { id: 'w0', week_meals: [{ count: 5 }] } }));
    expect(await readWeekCount(sb, 'h', '2026-12-07')).toEqual({ id: 'w0', count: 5 });
    expect(ops[0].filters).toEqual(expect.arrayContaining([['select', 'id, week_meals(count)'], ['eq', 'week_start', '2026-12-07']]));
    expect(await readWeekCount(stub(() => ({ data: null })).sb, 'h', '2026-12-07')).toBeNull();
    expect(await readWeekCount(stub(() => ({ data: { id: 'w0', week_meals: [] } })).sb, 'h', '2026-12-07')).toEqual({ id: 'w0', count: 0 });
  });
});
