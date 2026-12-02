import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { setMealSteps } from '@/lib/db/queries/meals';

interface Op {
  table: string;
  verb: 'select' | 'update';
  payload: unknown;
  filters: unknown[][];
}

/** A stand-in for the Supabase builder: records each operation; the update answers `updateError`, the read-back `steps`. */
function stub(steps: unknown, updateError: string | null = null) {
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
              const res =
                op.verb === 'update'
                  ? { data: null, error: updateError ? { message: updateError } : null }
                  : { data: { steps }, error: null };
              return (resolve: (v: unknown) => unknown) => resolve(res);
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

describe('setMealSteps', () => {
  it('adds steps only where the meal has none, writing nothing else', async () => {
    const { sb, ops } = stub(['Rinse the quinoa.']);
    const got = await setMealSteps(sb, 'm1', ['<b>Rinse</b> the quinoa.', ''], null);
    expect(got).toEqual(['Rinse the quinoa.']);
    const update = ops.find((o) => o.verb === 'update')!;
    expect(update.table).toBe('meals');
    expect(update.payload).toEqual({ steps: ['Rinse the quinoa.'] });
    expect(update.filters).toContainEqual(['eq', 'id', 'm1']);
    expect(update.filters).toContainEqual(['is', 'steps->>0', null]);
  });

  it('treats an empty list as none', async () => {
    const { sb, ops } = stub(['A']);
    await setMealSteps(sb, 'm1', ['A'], []);
    expect(ops[0].filters).toContainEqual(['is', 'steps->>0', null]);
  });

  it('changes steps only while the meal still has the count, first and last it showed', async () => {
    const { sb, ops } = stub(['X']);
    await setMealSteps(sb, 'm1', ['X'], ['A', 'B', 'C']);
    const f = ops.find((o) => o.verb === 'update')!.filters;
    expect(f).toContainEqual(['eq', 'steps->>0', 'A']);
    expect(f).toContainEqual(['eq', 'steps->>2', 'C']);
    expect(f).toContainEqual(['is', 'steps->>3', null]);
  });

  it('returns the steps the meal has now when another phone saved first', async () => {
    const { sb } = stub(['Theirs one.', 'Theirs two.']);
    expect(await setMealSteps(sb, 'm1', ['Mine.'], ['A'])).toEqual(['Theirs one.', 'Theirs two.']);
  });

  it('rejects no steps without a request', async () => {
    const { sb, ops } = stub(null);
    await expect(setMealSteps(sb, 'm1', [], null)).rejects.toThrow('no_steps');
    expect(ops).toEqual([]);
  });

  it('keeps the first 60', async () => {
    const { sb, ops } = stub(['A']);
    await setMealSteps(sb, 'm1', Array.from({ length: 61 }, (_, i) => `Step ${i}.`), null);
    expect((ops.find((o) => o.verb === 'update')!.payload as { steps: string[] }).steps).toHaveLength(60);
  });

  it('rejects when the update fails', async () => {
    const { sb } = stub(['A'], 'boom');
    await expect(setMealSteps(sb, 'm1', ['A'], null)).rejects.toThrow('boom');
  });

  it('rejects when the read-back has no steps', async () => {
    const { sb } = stub(null);
    await expect(setMealSteps(sb, 'm1', ['A'], null)).rejects.toThrow('That didn’t save.');
  });
});

describe('setMealSteps refreshes what to do ahead', () => {
  it('a soak step is followed by a refresh that finds it', async () => {
    const steps = ['Soak the dried beans overnight.'];
    const ops: Op[] = [];
    const row = { steps, name: 'Bean stew', ingredients: [], method: null, total_minutes: null, prep_by_hand: false };
    const sb = {
      from(table: string) {
        const op: Op = { table, verb: 'select', payload: undefined, filters: [] };
        ops.push(op);
        const builder: unknown = new Proxy(
          {},
          {
            get(_t, prop: string) {
              if (prop === 'then') return (resolve: (v: unknown) => unknown) => resolve({ data: row, error: null });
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
    await setMealSteps(sb, 'm1', steps, null);
    const ups = ops.filter((o) => o.verb === 'update');
    expect(ups).toHaveLength(2);
    const prep = (ups[1].payload as { prep: { kind: string }[] }).prep;
    expect(prep.map((p) => p.kind)).toContain('soak');
    expect(ups[1].filters).toContainEqual(['eq', 'prep_by_hand', false]);
  });
});
