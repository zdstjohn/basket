import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow } from '@/lib/db/rows';
import { fillPrep } from '@/lib/list/prep-client';
import { tacosRow } from './leftover-fixtures';

interface Op {
  payload: unknown;
  filters: unknown[][];
}

/** Records each update; `fail` answers an error on that (0-based) update, `throws` makes `from` throw. */
function stub(opts: { fail?: number; throws?: boolean } = {}) {
  const ops: Op[] = [];
  const sb = {
    from() {
      if (opts.throws) throw new Error('offline');
      const op: Op = { payload: undefined, filters: [] };
      const n = ops.length;
      ops.push(op);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              const error = opts.fail === n ? { message: 'nope' } : null;
              return (resolve: (v: unknown) => unknown) => resolve({ data: null, error });
            }
            return (...args: unknown[]) => {
              if (prop === 'update') op.payload = args[0];
              else if (prop === 'eq' || prop === 'is') op.filters.push([prop, ...args]);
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

let seq = 0;
const rows = (n: number, over: Partial<MealRow> = {}): MealRow[] =>
  Array.from({ length: n }, () => ({ ...tacosRow, id: `fill-${++seq}`, name: 'Slow cooker chili', prep: null, ...over }));

describe('fillPrep', () => {
  it('works out at most 20 meals per call, each only where prep is still empty', async () => {
    const { sb, ops } = stub();
    const got = await fillPrep(sb, rows(25));
    expect(got).toBe(20);
    expect(ops).toHaveLength(20);
    for (const op of ops) {
      expect(op.filters).toContainEqual(['is', 'prep', null]);
      expect((op.payload as { prep: { id: string }[] }).prep.map((p) => p.id)).toEqual(['slow']);
    }
  });

  it('skips meals that already have prep', async () => {
    const { sb, ops } = stub();
    expect(await fillPrep(sb, rows(2, { prep: [] }))).toBe(0);
    expect(ops).toHaveLength(0);
  });

  it('asks once per meal across two calls', async () => {
    const { sb, ops } = stub();
    const some = rows(3);
    await fillPrep(sb, some);
    await fillPrep(sb, some);
    expect(ops).toHaveLength(3);
    expect(ops.map((o) => o.filters.find((f) => f[0] === 'eq' && f[1] === 'id')?.[2])).toEqual(some.map((r) => r.id));
  });

  it('stops at the first error', async () => {
    const { sb, ops } = stub({ fail: 1 });
    expect(await fillPrep(sb, rows(4))).toBe(1);
    expect(ops).toHaveLength(2);
  });

  it('resolves, never rejects, when the client throws', async () => {
    const { sb } = stub({ throws: true });
    await expect(fillPrep(sb, rows(2))).resolves.toBe(0);
  });
});
