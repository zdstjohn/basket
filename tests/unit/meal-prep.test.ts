import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { prepFor, refreshPrep, setMealFacts, setMealPrep, updateMeal } from '@/lib/db/queries/meals';
import type { PrepItem } from '@/lib/domain/prep';

interface Op {
  table: string;
  verb: 'select' | 'update';
  payload: unknown;
  filters: unknown[][];
}

/** Records each operation. A read answers `row`; an update answers `row` merged with what it wrote. */
function stub(row: Record<string, unknown>) {
  const ops: Op[] = [];
  const sb = {
    from(table: string) {
      const op: Op = { table, verb: 'select', payload: undefined, filters: [] };
      ops.push(op);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              const data = op.verb === 'update' ? { ...row, ...(op.payload as object) } : row;
              return (resolve: (v: unknown) => unknown) => resolve({ data, error: null });
            }
            return (...args: unknown[]) => {
              if (prop === 'update') {
                op.verb = 'update';
                op.payload = args[0];
              } else if (prop === 'eq' || prop === 'is') op.filters.push([prop, ...args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  } as unknown as SupabaseClient<Database>;
  return { sb, ops };
}

const updates = (ops: Op[]) => ops.filter((o) => o.verb === 'update');
const reads = (ops: Op[]) => ops.filter((o) => o.verb === 'select');

const chiliRow = {
  id: 'm1',
  name: 'Slow-cooker three-bean chili',
  steps: null,
  ingredients: [],
  method: null,
  total_minutes: null,
  prep_by_hand: false,
};

describe('prepFor', () => {
  it('finds a slow cooker of 8 hours from the name alone', () => {
    const got = prepFor({ name: 'Slow-cooker three-bean chili', steps: null, ingredients: [], method: null, total_minutes: null });
    expect(got).toEqual([{ id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true }]);
  });

  it('reads stored steps and lines through the cleaners', () => {
    const got = prepFor({ name: 'Beans', steps: ['Soak the dried beans overnight.', 42] as never, ingredients: 'nope' as never, method: 'nope' as never, total_minutes: null });
    expect(got.map((p) => p.id)).toEqual(['soak']);
  });
});

describe('setMealPrep', () => {
  it('writes the cleaned list, marked as set by hand', async () => {
    const { sb, ops } = stub(chiliRow);
    const long = 'x'.repeat(200);
    const items = [
      { id: 'a1', kind: 'other', text: long, when: 'night_before', hours: null, on: true },
      { id: 'BAD!', kind: 'other', text: 'dropped', when: 'night_before', hours: null, on: true },
    ] as PrepItem[];
    await setMealPrep(sb, 'm1', items);
    const [u] = updates(ops);
    expect(u.table).toBe('meals');
    expect(u.payload).toEqual({ prep: [{ id: 'a1', kind: 'other', text: 'x'.repeat(80), when: 'night_before', hours: null, on: true }], prep_by_hand: true });
    expect(u.filters).toContainEqual(['eq', 'id', 'm1']);
    expect(updates(ops)).toHaveLength(1);
  });
});

describe('refreshPrep', () => {
  it('writes what the recipe says only while the list was never edited by hand', async () => {
    const { sb, ops } = stub(chiliRow);
    await refreshPrep(sb, 'm1');
    const [u] = updates(ops);
    expect(u.payload).toEqual({ prep: prepFor(chiliRow) });
    expect(u.filters).toContainEqual(['eq', 'id', 'm1']);
    expect(u.filters).toContainEqual(['eq', 'prep_by_hand', false]);
  });

  it('never touches a list edited by hand', async () => {
    const { sb, ops } = stub({ ...chiliRow, prep_by_hand: true });
    await refreshPrep(sb, 'm1');
    expect(reads(ops)).toHaveLength(1);
    expect(updates(ops)).toHaveLength(0);
  });
});

describe('writes that change what is needed ahead refresh it', () => {
  it('setMealFacts with a method is followed by a refresh', async () => {
    const { sb, ops } = stub(chiliRow);
    await setMealFacts(sb, 'm1', { method: 'slow_cooker' });
    const ups = updates(ops);
    expect(ups[0].payload).toEqual({ method: 'slow_cooker' });
    expect(ups).toHaveLength(2);
    expect(ups[1].payload).toHaveProperty('prep');
    expect(ups[1].filters).toContainEqual(['eq', 'prep_by_hand', false]);
  });

  it('setMealFacts with nothing to write sends nothing', async () => {
    const { sb, ops } = stub(chiliRow);
    await setMealFacts(sb, 'm1', {});
    expect(ops).toHaveLength(0);
  });

  it('updateMeal with new ingredients reads the meal and refreshes', async () => {
    const { sb, ops } = stub(chiliRow);
    await updateMeal(sb, 'm1', { ingredients: [] });
    const ups = updates(ops);
    expect(ups).toHaveLength(2);
    expect(ups[1].payload).toHaveProperty('prep');
    expect(reads(ops)).toHaveLength(1);
  });

  it('updateMeal with only a name does not refresh', async () => {
    const { sb, ops } = stub(chiliRow);
    await updateMeal(sb, 'm1', { name: 'Chili' });
    expect(ops).toHaveLength(1);
  });
});
