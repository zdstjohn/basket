import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { addWeekMeals, listPlanMeals, removeWeekMeals } from '@/lib/db/queries/plan';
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

  it('counts nights already holding the same meal at the usual amount as added, with no bump', async () => {
    const { sb, ops } = stub((op) => {
      if (isUpsert(op)) return { data: [] };
      if (isReadBack(op))
        return {
          data: rows.map((r, i) => ({ id: `saved${i}`, day: r.day, meal_id: r.mealId, servings_override: null, leftover_of: null })),
        };
      return undefined;
    });
    const res = await addWeekMeals(sb, { ...base, rows });
    expect(res).toEqual({
      added: [
        { id: 'saved0', day: 'mon', mealId: 'm1' },
        { id: 'saved1', day: 'tue', mealId: 'm2' },
        { id: 'saved2', day: 'wed', mealId: 'm3' },
      ],
      skipped: [],
    });
    expect(filtersOf(ops.find(isReadBack)!, 'in')).toEqual([['in', 'day', ['mon', 'tue', 'wed']]]);
    expect(ops.some((o) => o.table === 'meals')).toBe(false);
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
    expect(res).toEqual({ added: [{ id: 'n2', day: 'wed', mealId: 'm3' }], skipped: ['mon', 'tue'] });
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

  it('writes nothing for no rows, and refuses the same night twice', async () => {
    const empty = stub();
    expect(await addWeekMeals(empty.sb, { ...base, rows: [] })).toEqual({ added: [], skipped: [] });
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
    expect(res).toEqual({ removed: ['mon'], kept: ['tue'] });
    expect(ops.map((o) => [o.table, o.verb, o.filters])).toEqual([
      ['week_meals', 'delete', [['eq', 'id', 'n0'], ['eq', 'meal_id', 'm1'], ['is', 'servings_override', null], ['select', 'id']]],
      ['week_meals', 'delete', [['eq', 'id', 'n1'], ['eq', 'meal_id', 'm2'], ['is', 'servings_override', null], ['select', 'id']]],
    ]);
    expect(ops.some((o) => o.table === 'meals')).toBe(false);
  });

  it('throws when a delete fails', async () => {
    const { sb } = stub(() => ({ error: { message: 'nope' } }));
    await expect(removeWeekMeals(sb, added)).rejects.toThrow('nope');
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
