import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';

export type Verb = 'select' | 'insert' | 'update' | 'upsert' | 'delete';
export type Filter = [string, ...unknown[]];
export interface Op {
  table: string;
  verb: Verb;
  payload: unknown;
  filters: Filter[];
}
export type Result = { data: unknown; error: { message: string; code?: string } | null };

/** A stand-in for the Supabase builder: records each operation, and answers it from `answer`. */
export function stub(answer: (op: Op) => Partial<Result> | undefined = () => undefined) {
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
              const r = answer(op);
              const res: Result = { data: null, error: null, ...r };
              // An update asked to return its rows answers with one row unless the test says otherwise.
              if (op.verb === 'update' && op.filters.some(([f]) => f === 'select') && !r?.error && !(r && 'data' in r)) res.data = [{ id: 'x' }];
              return (resolve: (v: unknown) => unknown) => resolve(res);
            }
            return (...args: unknown[]) => {
              if (prop === 'insert' || prop === 'update' || prop === 'upsert') {
                op.verb = prop;
                op.payload = args[0];
              } else if (prop === 'delete') {
                op.verb = 'delete';
              } else {
                op.filters.push([prop, ...args]);
              }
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
