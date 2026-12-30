import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { listPrepDinners, markPrep } from '@/lib/db/queries/reminders';
import { prepFor } from '@/lib/db/queries/meals';
import { slow, soak } from './reminders-fixtures';

type Result = { data: unknown; error: unknown };
const calls: { table: string; op: string; args: unknown[] }[] = [];
const rpc = vi.fn();

/** A chainable stand-in for the query builder: every filter is recorded, and awaiting answers the table's result. */
function stub(tables: Record<string, Result>) {
  const from = (table: string) => {
    const result = tables[table] ?? { data: [], error: null };
    const builder: Record<string, unknown> = {};
    for (const op of ['select', 'eq', 'gte', 'lte', 'in', 'is', 'order', 'limit']) {
      builder[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        return builder;
      };
    }
    builder.then = (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
    return builder;
  };
  return { from, rpc } as unknown as SupabaseClient<Database>;
}

const meal = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Meal ${id}`,
  steps: null,
  ingredients: [],
  method: null,
  total_minutes: null,
  prep: [soak],
  ...over,
});
const wm = (id: string, week_id: string, day: string, meal_id: string, over: Record<string, unknown> = {}) => ({
  id,
  week_id,
  day,
  meal_id,
  slot: 'dinner',
  leftover_of: null,
  picked_by: null,
  prep_done: [],
  ...over,
});

const weeks = { data: [{ id: 'w1', week_start: '2026-11-22' }, { id: 'w2', week_start: '2026-11-29' }], error: null };

beforeEach(() => {
  calls.length = 0;
  rpc.mockReset();
});

describe('listPrepDinners', () => {
  it('finds Saturday in the first week and Sunday in the second, each with its own date', async () => {
    const sb = stub({
      weeks,
      week_meals: {
        data: [
          wm('a', 'w1', 'sat', 'm1', { prep_done: ['soak'] }),
          wm('b', 'w2', 'sun', 'm2'),
          wm('c', 'w1', 'fri', 'm1'), // Friday is neither date
          wm('d', 'w2', 'mon', 'm2'),
        ],
        error: null,
      },
      meals: { data: [meal('m1'), meal('m2', { prep: [slow] })], error: null },
    });
    const got = await listPrepDinners(sb, 'h1', ['2026-11-28', '2026-11-29']);
    expect(got.dinners).toEqual([
      { weekMealId: 'a', mealId: 'm1', date: '2026-11-28', name: 'Meal m1', prep: [soak], prepDone: ['soak'] },
      { weekMealId: 'b', mealId: 'm2', date: '2026-11-29', name: 'Meal m2', prep: [slow], prepDone: [] },
    ]);
    expect(got.unworked).toEqual([]);
    // Weeks that can hold the second date: starting from six days before it up to it.
    expect(calls).toContainEqual({ table: 'weeks', op: 'gte', args: ['week_start', '2026-11-23'] });
    expect(calls).toContainEqual({ table: 'weeks', op: 'lte', args: ['week_start', '2026-11-29'] });
    expect(calls).toContainEqual({ table: 'weeks', op: 'eq', args: ['household_id', 'h1'] });
    expect(calls).toContainEqual({ table: 'week_meals', op: 'eq', args: ['slot', 'dinner'] });
    expect(calls).toContainEqual({ table: 'week_meals', op: 'is', args: ['leftover_of', null] });
    expect(calls).toContainEqual({ table: 'week_meals', op: 'in', args: ['week_id', ['w1', 'w2']] });
  });

  it('drops a lunch, a leftovers night and a row whose meal is gone', async () => {
    const sb = stub({
      weeks,
      week_meals: {
        data: [
          wm('lunch', 'w1', 'sat', 'm1', { slot: 'lunch' }),
          wm('left', 'w2', 'sun', 'm1', { leftover_of: 'a' }),
          wm('gone', 'w2', 'sun', 'missing'),
          wm('keep', 'w1', 'sat', 'm1'),
        ],
        error: null,
      },
      meals: { data: [meal('m1')], error: null },
    });
    const got = await listPrepDinners(sb, 'h1', ['2026-11-28', '2026-11-29']);
    expect(got.dinners.map((d) => d.weekMealId)).toEqual(['keep']);
  });

  it('reads junk prep as nothing, and works out a meal never worked out, listing it as unworked', async () => {
    const chili = meal('m2', { name: 'Slow-cooker three-bean chili', prep: null });
    const sb = stub({
      weeks,
      week_meals: { data: [wm('a', 'w1', 'sat', 'm1', { prep_done: 'junk' }), wm('b', 'w2', 'sun', 'm2')], error: null },
      meals: { data: [meal('m1', { prep: { nope: true } }), chili], error: null },
    });
    const got = await listPrepDinners(sb, 'h1', ['2026-11-28', '2026-11-29']);
    expect(got.dinners[0]).toMatchObject({ weekMealId: 'a', prep: [], prepDone: [] });
    expect(got.dinners[1].prep).toEqual(prepFor(chili as never));
    expect(got.dinners[1].prep.map((p) => p.id)).toEqual(['slow']);
    expect(got.unworked).toEqual([chili]);
  });

  it('asks for nothing more when there is no week', async () => {
    const sb = stub({ weeks: { data: [], error: null } });
    expect(await listPrepDinners(sb, 'h1', ['2026-11-28', '2026-11-29'])).toEqual({ dinners: [], unworked: [] });
    expect(calls.some((c) => c.table !== 'weeks')).toBe(false);
  });

  it('throws when a read fails', async () => {
    await expect(listPrepDinners(stub({ weeks: { data: null, error: { message: 'down' } } }), 'h1', ['2026-11-28', '2026-11-29'])).rejects.toThrow('down');
    await expect(
      listPrepDinners(stub({ weeks, week_meals: { data: null, error: { message: 'wm down' } } }), 'h1', ['2026-11-28', '2026-11-29']),
    ).rejects.toThrow('wm down');
  });
});

describe('markPrep', () => {
  it('marks through prep_mark and returns what is now done', async () => {
    rpc.mockResolvedValue({ data: ['soak', 'slow'], error: null });
    expect(await markPrep(stub({}), 'wm1', 'slow', true)).toEqual(['soak', 'slow']);
    expect(rpc).toHaveBeenCalledWith('prep_mark', { p_week_meal: 'wm1', p_item: 'slow', p_done: true });
  });

  it('throws when the call fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(markPrep(stub({}), 'wm1', 'slow', false)).rejects.toThrow('not_found');
  });
});
