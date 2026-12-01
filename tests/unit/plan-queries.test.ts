import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow } from '@/lib/db/rows';
import { AddUnfinishedError, PLAN_COLUMNS, UndoFailedError, addWeekMeals, listPlanMeals, removeWeekMeals } from '@/lib/db/queries/plan';
import { stub, type Op } from '../helpers/sb-stub';

type Sb = SupabaseClient<Database>;

/** The shared stub records a write's first argument only; this also keeps the options each upsert was sent with. */
function withUpsertOptions(sb: Sb) {
  const options: unknown[] = [];
  const wrapped = {
    from(table: string) {
      const builder = (sb as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> }).from(table);
      return new Proxy(builder, {
        get(target, prop: string) {
          const value = Reflect.get(target, prop) as unknown;
          if (prop !== 'upsert') return value;
          return (...args: unknown[]) => {
            options.push(args[1]);
            return (value as (...a: unknown[]) => unknown)(...args);
          };
        },
      });
    },
  } as unknown as Sb;
  return { sb: wrapped, options };
}

const base = { householdId: 'h1', weekId: 'w1', slot: 'dinner' };
const rows = [
  { day: 'mon' as const, mealId: 'm1' },
  { day: 'tue' as const, mealId: 'm2' },
  { day: 'wed' as const, mealId: 'm3' },
];
const filtersOf = (o: Op, ...names: string[]) => o.filters.filter(([f]) => names.includes(f));
const isUpsert = (o: Op) => o.table === 'week_meals' && o.verb === 'upsert';
const isReadBack = (o: Op) => o.table === 'week_meals' && o.verb === 'select';

afterEach(() => vi.restoreAllMocks());

describe('addWeekMeals', () => {
  it('inserts the exact rows, ignoring nights already taken (never replacing them)', async () => {
    const s = stub((op) =>
      isUpsert(op) ? { data: rows.map((r, i) => ({ id: `n${i}`, day: r.day, meal_id: r.mealId })) } : undefined,
    );
    const { sb, options } = withUpsertOptions(s.sb);
    const res = await addWeekMeals(sb, { ...base, rows });
    const up = s.ops[0];
    expect(up.table).toBe('week_meals');
    expect(up.verb).toBe('upsert');
    expect(up.payload).toEqual(
      rows.map((r) => ({
        household_id: 'h1',
        week_id: 'w1',
        day: r.day,
        slot: 'dinner',
        meal_id: r.mealId,
        servings_override: null,
        leftover_of: null,
      })),
    );
    expect(options).toEqual([{ onConflict: 'week_id,day,slot', ignoreDuplicates: true }]);
    expect(filtersOf(up, 'select')).toEqual([['select', 'id, day, meal_id']]);
    expect(s.ops.some((o) => o.verb === 'update' || o.verb === 'delete' || o.verb === 'insert')).toBe(false);
    expect(s.ops.some(isReadBack)).toBe(false);
    expect(res).toEqual({
      added: [
        { id: 'n0', day: 'mon', mealId: 'm1' },
        { id: 'n1', day: 'tue', mealId: 'm2' },
        { id: 'n2', day: 'wed', mealId: 'm3' },
      ],
      skipped: [],
      alreadyPlanned: [],
    });
  });

  it('skips a night that holds another dinner, and bumps only the two it inserted', async () => {
    const { sb, ops } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n0', day: 'mon', meal_id: 'm1' }, { id: 'n1', day: 'tue', meal_id: 'm2' }] };
      if (isReadBack(op)) return { data: [{ id: 'old', day: 'wed', meal_id: 'other', servings_override: null, leftover_of: null }] };
      if (op.table === 'meals' && op.verb === 'select') return { data: [{ id: 'm1', times_planned: 2 }, { id: 'm2', times_planned: 0 }] };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res).toEqual({
      added: [
        { id: 'n0', day: 'mon', mealId: 'm1' },
        { id: 'n1', day: 'tue', mealId: 'm2' },
      ],
      skipped: ['wed'],
      alreadyPlanned: [],
    });
    const back = ops.find(isReadBack)!;
    expect(filtersOf(back, 'select', 'eq', 'in')).toEqual([
      ['select', 'id, day, meal_id, servings_override, leftover_of'],
      ['eq', 'week_id', 'w1'],
      ['eq', 'slot', 'dinner'],
      ['in', 'day', ['wed']],
    ]);
    const meals = ops.filter((o) => o.table === 'meals');
    expect(filtersOf(meals[0], 'in')).toEqual([['in', 'id', ['m1', 'm2']]]);
    expect(meals.slice(1).map((o) => [o.verb, o.payload, filtersOf(o, 'eq')])).toEqual([
      ['update', { times_planned: 3 }, [['eq', 'id', 'm1']]],
      ['update', { times_planned: 1 }, [['eq', 'id', 'm2']]],
    ]);
  });

  it('reports nights already holding the same meal at the usual amount as already planned, never as added, with no bump', async () => {
    const { sb, ops } = stub((op) => {
      if (isUpsert(op)) return { data: [] };
      if (isReadBack(op))
        return {
          data: rows.map((r, i) => ({ id: `saved${i}`, day: r.day, meal_id: r.mealId, servings_override: null, leftover_of: null })),
        };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res).toEqual({ added: [], skipped: [], alreadyPlanned: ['mon', 'tue', 'wed'] });
    expect(filtersOf(ops.find(isReadBack)!, 'in')).toEqual([['in', 'day', ['mon', 'tue', 'wed']]]);
    expect(ops.some((o) => o.table === 'meals')).toBe(false);
  });

  it('keeps an already-planned night out of what Undo can delete', async () => {
    const { sb } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n0', day: 'mon', meal_id: 'm1' }] };
      if (isReadBack(op))
        return {
          data: [
            { id: 'mine', day: 'tue', meal_id: 'm2', servings_override: null, leftover_of: null },
            { id: 'other', day: 'wed', meal_id: 'x', servings_override: null, leftover_of: null },
          ],
        };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res).toEqual({ added: [{ id: 'n0', day: 'mon', mealId: 'm1' }], skipped: ['wed'], alreadyPlanned: ['tue'] });
    const undo = stub((op) => (op.verb === 'delete' ? { data: [{ id: 'n0' }] } : undefined));
    await removeWeekMeals(undo.sb, res.added);
    const deleted = undo.ops.filter((o) => o.verb === 'delete').map((o) => filtersOf(o, 'eq')[0][2]);
    expect(deleted).toEqual(['n0']);
    expect(deleted).not.toContain('mine');
  });

  it('skips the same meal when it is doubled or is a leftovers night', async () => {
    const { sb } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n2', day: 'wed', meal_id: 'm3' }] };
      if (isReadBack(op))
        return {
          data: [
            { id: 'a', day: 'mon', meal_id: 'm1', servings_override: 8, leftover_of: null },
            { id: 'b', day: 'tue', meal_id: 'm2', servings_override: 0, leftover_of: 'c' },
          ],
        };
      if (op.table === 'meals' && op.verb === 'select') return { data: [{ id: 'm3', times_planned: 0 }] };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res).toEqual({ added: [{ id: 'n2', day: 'wed', mealId: 'm3' }], skipped: ['mon', 'tue'], alreadyPlanned: [] });
  });

  it('still resolves with the result when the bump fails, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = stub((op) => {
      if (isUpsert(op)) return { data: rows.map((r, i) => ({ id: `n${i}`, day: r.day, meal_id: r.mealId })) };
      if (op.table === 'meals') return { error: { message: 'boom' } };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res.added).toHaveLength(3);
    expect(res.skipped).toEqual([]);
    expect(log).toHaveBeenCalledWith('times_planned bump failed', 'boom');
  });

  it('throws when the insert fails', async () => {
    const { sb, ops } = stub((op) => (isUpsert(op) ? { error: { message: 'denied', code: '42501' } } : undefined));
    await expect(addWeekMeals(sb, { ...base, rows })).rejects.toThrow('denied');
    expect(ops.some((o) => o.table === 'meals')).toBe(false);
  });

  it('throws when the read-back fails', async () => {
    const { sb } = stub((op) => (isReadBack(op) ? { error: { message: 'lookup' } } : isUpsert(op) ? { data: [] } : undefined));
    await expect(addWeekMeals(sb, { ...base, rows })).rejects.toThrow('lookup');
  });

  it('throws when a night neither took the row nor holds one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = stub((op) => (isUpsert(op) ? { data: [] } : isReadBack(op) ? { data: [] } : undefined));
    await expect(addWeekMeals(sb, { ...base, rows })).rejects.toThrow();
  });

  it('M2: a read-back that fails after rows went in throws an error carrying them, and still bumps them', async () => {
    const { sb, ops } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n0', day: 'mon', meal_id: 'm1' }] };
      if (isReadBack(op)) return { error: { message: 'lookup' } };
      if (op.table === 'meals' && op.verb === 'select') return { data: [{ id: 'm1', times_planned: 2 }] };
      return undefined;
    });
    const err = await addWeekMeals(sb, { ...base, rows }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(AddUnfinishedError);
    expect((err as AddUnfinishedError).message).toBe('lookup');
    expect((err as AddUnfinishedError).result).toEqual({ added: [{ id: 'n0', day: 'mon', mealId: 'm1' }], skipped: [], alreadyPlanned: [] });
    expect(ops.some((o) => o.table === 'meals' && o.verb === 'update')).toBe(true);
  });

  it('M2: a night that vanished mid-save throws an error carrying what went in and what was found', async () => {
    const { sb } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n0', day: 'mon', meal_id: 'm1' }] };
      if (isReadBack(op)) return { data: [{ id: 'old', day: 'tue', meal_id: 'other', servings_override: null, leftover_of: null }] };
      return undefined;
    });
    const err = await addWeekMeals(sb, { ...base, rows }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(AddUnfinishedError);
    expect((err as AddUnfinishedError).result).toEqual({ added: [{ id: 'n0', day: 'mon', mealId: 'm1' }], skipped: ['tue'], alreadyPlanned: [] });
  });

  it('writes nothing for no rows, and refuses the same night twice', async () => {
    const empty = stub();
    expect(await addWeekMeals(empty.sb, { ...base, rows: [] })).toEqual({ added: [], skipped: [], alreadyPlanned: [] });
    expect(empty.ops).toEqual([]);
    const twice = stub();
    await expect(
      addWeekMeals(twice.sb, { ...base, rows: [{ day: 'mon', mealId: 'm1' }, { day: 'mon', mealId: 'm2' }] }),
    ).rejects.toThrow();
    expect(twice.ops).toEqual([]);
  });
});

describe('removeWeekMeals', () => {
  const added = [
    { id: 'n0', day: 'mon' as const, mealId: 'm1' },
    { id: 'n1', day: 'tue' as const, mealId: 'm2' },
  ];

  it('deletes only rows still holding the added meal at the usual amount; an empty answer is kept', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: filtersOf(op, 'eq')[0][2] === 'n0' ? [{ id: 'n0' }] : [] } : undefined));
    const res = await removeWeekMeals(sb, added);
    expect(res).toEqual({ removed: ['mon'], kept: ['tue'], failed: [] });
    expect(ops.map((o) => [o.table, o.verb, o.filters])).toEqual([
      ['week_meals', 'delete', [['eq', 'id', 'n0'], ['eq', 'meal_id', 'm1'], ['is', 'servings_override', null], ['select', 'id']]],
      ['week_meals', 'delete', [['eq', 'id', 'n1'], ['eq', 'meal_id', 'm2'], ['is', 'servings_override', null], ['select', 'id']]],
    ]);
    expect(ops.some((o) => o.table === 'meals')).toBe(false);
  });

  it('finishes the loop when a delete fails partway, and throws an error carrying what happened to each night', async () => {
    const three = [...added, { id: 'n2', day: 'wed' as const, mealId: 'm3' }];
    const { sb, ops } = stub((op) => {
      if (op.verb !== 'delete') return undefined;
      const id = filtersOf(op, 'eq')[0][2];
      if (id === 'n1') return { error: { message: 'nope' } };
      return { data: id === 'n0' ? [{ id }] : [] };
    });
    const e = await removeWeekMeals(sb, three).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UndoFailedError);
    expect((e as UndoFailedError).result).toEqual({ removed: ['mon'], kept: ['wed'], failed: ['tue'] });
    expect((e as Error).message).toContain('nope');
    expect(ops.filter((o) => o.verb === 'delete')).toHaveLength(3);
  });

  it('carries every night as failed when every delete fails', async () => {
    const { sb } = stub(() => ({ error: { message: 'nope' } }));
    const e = await removeWeekMeals(sb, added).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UndoFailedError);
    expect((e as UndoFailedError).result).toEqual({ removed: [], kept: [], failed: ['mon', 'tue'] });
  });
});

describe('listPlanMeals', () => {
  it('reads favorites and meals planned before, named columns without steps, newest 500', async () => {
    const { sb, ops } = stub(() => ({ data: [{ id: 'a', name: 'Tacos', is_regular: true }] }));
    const res = await listPlanMeals(sb, 'h1');
    expect(ops).toHaveLength(1);
    const op = ops[0];
    expect(op.table).toBe('meals');
    const [[, columns]] = filtersOf(op, 'select') as [[string, string]];
    const names = columns.split(',').map((c) => c.trim());
    expect(names).toContain('is_regular');
    expect(names).toContain('times_planned');
    expect(names).not.toContain('steps');
    expect(names).not.toContain('*');
    expect(filtersOf(op, 'eq', 'or', 'order', 'limit')).toEqual([
      ['eq', 'household_id', 'h1'],
      ['or', 'is_favorite.eq.true,times_planned.gt.0'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 500],
    ]);
    expect(res).toEqual([{ id: 'a', name: 'Tacos', is_regular: true, steps: null }]);
  });

  it('reads a row with no is_regular as not a regular', async () => {
    const { sb } = stub(() => ({ data: [{ id: 'a' }] }));
    const [row] = await listPlanMeals(sb, 'h1');
    expect((row as { is_regular?: unknown }).is_regular).toBe(false);
  });

  it('throws when the read fails', async () => {
    const { sb } = stub(() => ({ error: { message: 'down' } }));
    await expect(listPlanMeals(sb, 'h1')).rejects.toThrow('down');
  });
});

describe('PLAN_COLUMNS', () => {
  // Every field of the committed meals Row except steps. A column added to the Row type makes this object fail
  // typecheck until it is listed here, and the test below then fails until PLAN_COLUMNS reads it.
  // is_regular is checked on its own: it arrives with Task 1's types. TODO(Task 1): fold it in here.
  const planned: Record<Exclude<keyof MealRow, 'steps' | 'is_regular'>, true> = {
    id: true,
    created_at: true,
    household_id: true,
    name: true,
    base_servings: true,
    ingredients: true,
    veg_swap: true,
    everyone_vegetarian: true,
    is_favorite: true,
    photo_credit: true,
    photo_credit_url: true,
    photo_path: true,
    photo_preview: true,
    photo_url: true,
    photo_width: true,
    source_url: true,
    times_planned: true,
    facts_checked_at: true,
    likes: true,
    make_ahead: true,
    method: true,
    person_changes: true,
    rating: true,
    rating_count: true,
    total_minutes: true,
  };

  it('reads every field of the meals Row except steps, and is_regular', () => {
    const names = PLAN_COLUMNS.split(',').map((c) => c.trim());
    expect(names.filter((n) => !(n in planned)).sort()).toEqual(['is_regular']);
    expect(Object.keys(planned).filter((k) => !names.includes(k))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });
});
