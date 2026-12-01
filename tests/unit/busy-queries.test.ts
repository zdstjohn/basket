import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { readBusy, setBusyChoice } from '@/lib/db/queries/busy';

type Verb = 'select' | 'update';
interface Op {
  table: string;
  verb: Verb;
  payload: unknown;
  filters: unknown[][];
}
type Result = { data: unknown; error: { message: string } | null };

/**
 * A stand-in for the Supabase builder: records each operation; reads answer from the two lists, and a successful update
 * changes them. The first `lost` successful updates are undone at once, as another phone writing the same list would.
 */
function stub(lists: { every?: unknown; week?: unknown }, failUpdate?: number, emptyUpdate?: number, lost = 0) {
  const ops: Op[] = [];
  let updates = 0;
  const sb = {
    from(table: string) {
      const op: Op = { table, verb: 'select', payload: undefined, filters: [] };
      ops.push(op);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              const res: Result = { data: null, error: null };
              if (op.verb === 'select') res.data = { busy_days: table === 'households' ? (lists.every ?? null) : (lists.week ?? null) };
              else {
                const n = ++updates;
                if (failUpdate === n) res.error = { message: 'boom' };
                // An update the row-level rules do not let through changes no row and returns none.
                else res.data = emptyUpdate === n ? [] : [{ id: 'row' }];
                if (!res.error && emptyUpdate !== n) {
                  const days = (op.payload as { busy_days: unknown }).busy_days;
                  if (lost > 0) lost--;
                  else if (table === 'households') lists.every = days;
                  else lists.week = days;
                }
              }
              return (resolve: (v: unknown) => unknown) => resolve(res);
            }
            return (...args: unknown[]) => {
              if (prop === 'update') {
                op.verb = 'update';
                op.payload = args[0];
              } else op.filters.push([prop, ...args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  } as unknown as SupabaseClient<Database>;
  return { sb, writes: () => ops.filter((o) => o.verb === 'update') };
}

describe('readBusy', () => {
  it('cleans both lists', async () => {
    const { sb } = stub({ every: ['tue', 'junk'], week: null });
    expect(await readBusy(sb, 'h1', 'w1')).toEqual({ every: ['tue'], thisWeek: [] });
  });
});

describe('setBusyChoice', () => {
  it('writes only the week list when only it changed', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] });
    const r = await setBusyChoice(sb, 'h1', 'w1', 'thu', 'week');
    expect(writes().map((o) => [o.table, o.payload])).toEqual([['weeks', { busy_days: ['thu'] }]]);
    expect(r).toEqual({ every: ['tue'], thisWeek: ['thu'] });
  });
  it('writes only the household list when only it changed', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] });
    await setBusyChoice(sb, 'h1', 'w1', 'tue', 'no');
    expect(writes().map((o) => [o.table, o.payload])).toEqual([['households', { busy_days: [] }]]);
  });
  it('week to every writes the gaining list (households) first', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: ['thu'] });
    await setBusyChoice(sb, 'h1', 'w1', 'thu', 'every');
    expect(writes().map((o) => [o.table, o.payload])).toEqual([
      ['households', { busy_days: ['tue', 'thu'] }],
      ['weeks', { busy_days: [] }],
    ]);
  });
  it('every to week writes the gaining list (weeks) first', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] });
    await setBusyChoice(sb, 'h1', 'w1', 'tue', 'week');
    expect(writes().map((o) => [o.table, o.payload])).toEqual([
      ['weeks', { busy_days: ['tue'] }],
      ['households', { busy_days: [] }],
    ]);
  });
  it('writes nothing when the choice changes nothing', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] });
    const r = await setBusyChoice(sb, 'h1', 'w1', 'sat', 'no');
    expect(writes()).toHaveLength(0);
    expect(r).toEqual({ every: ['tue'], thisWeek: [] });
  });
  it('starts from the database, not from the caller', async () => {
    const { sb, writes } = stub({ every: ['mon'], week: [] });
    await setBusyChoice(sb, 'h1', 'w1', 'thu', 'every');
    expect(writes().map((o) => o.payload)).toEqual([{ busy_days: ['mon', 'thu'] }]);
  });
  it('rejects when the first update fails and makes no second', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: ['thu'] }, 1);
    await expect(setBusyChoice(sb, 'h1', 'w1', 'thu', 'every')).rejects.toThrow('boom');
    expect(writes()).toHaveLength(1);
  });
  it('asks the update for the changed row', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] });
    await setBusyChoice(sb, 'h1', 'w1', 'thu', 'week');
    expect(writes()[0].filters).toContainEqual(['select', 'id']);
  });
  it('rejects an update that changed no row, and makes no second write', async () => {
    const { sb, writes } = stub({ every: [], week: ['thu'] }, undefined, 1);
    await expect(setBusyChoice(sb, 'h1', 'w1', 'thu', 'every')).rejects.toThrow();
    expect(writes()).toHaveLength(1);
  });
  it('reads the lists again after writing and returns what the database has', async () => {
    const { sb } = stub({ every: ['tue'], week: [] });
    expect(await setBusyChoice(sb, 'h1', 'w1', 'thu', 'week')).toEqual({ every: ['tue'], thisWeek: ['thu'] });
  });
  it('applies the choice once more when another phone undid it, and keeps the other phone’s night', async () => {
    const lists = { every: ['tue'] as unknown, week: [] as unknown };
    const { sb, writes } = stub(lists, undefined, undefined, 1);
    const r = await setBusyChoice(sb, 'h1', 'w1', 'thu', 'week');
    expect(writes().map((o) => [o.table, o.payload])).toEqual([
      ['weeks', { busy_days: ['thu'] }],
      ['weeks', { busy_days: ['thu'] }],
    ]);
    expect(r).toEqual({ every: ['tue'], thisWeek: ['thu'] });
  });
  it('says it did not save when the choice still does not hold after one more try', async () => {
    const { sb, writes } = stub({ every: ['tue'], week: [] }, undefined, undefined, 2);
    await expect(setBusyChoice(sb, 'h1', 'w1', 'thu', 'week')).rejects.toThrow('That didn’t save.');
    expect(writes()).toHaveLength(2);
  });
});
