import type { SupabaseClient } from '@supabase/supabase-js';
import type { MealRow } from '@/lib/db/rows';
import type { Database, Json } from '@/lib/db/types';
import { prepFor } from '@/lib/db/queries/meals';

type Sb = SupabaseClient<Database>;

const MAX_PER_CALL = 20;
/** Meals already worked out in this visit: a screen never asks twice. An id joins it when its write starts. */
const attempted = new Set<string>();

/**
 * Browser only. A meal saved before prep was kept (prep null) gets its list worked out from what is saved on it, the
 * first time it shows on This week or in Favorites. At most 20 per call, one at a time, each only where prep is still
 * empty, so a list saved meanwhile (by hand or by the other phone) stays. Stops at the first error; resolves to how
 * many were written and never rejects. Realtime brings in what it writes.
 */
export async function fillPrep(sb: Sb, rows: MealRow[]): Promise<number> {
  const picked = rows.filter((r) => r.prep === null && !attempted.has(r.id)).slice(0, MAX_PER_CALL);
  let done = 0;
  for (const row of picked) {
    attempted.add(row.id);
    try {
      const { error } = await sb
        .from('meals')
        .update({ prep: prepFor(row) as unknown as Json })
        .eq('id', row.id)
        .is('prep', null);
      if (error) break;
      done++;
    } catch {
      break;
    }
  }
  return done;
}
