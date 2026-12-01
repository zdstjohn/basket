// "I need it" on a row a use-it-up food covers: the food comes off Use it up, so the row is bought again.
import type { SupabaseClient } from '@supabase/supabase-js';
import { removeUseUp } from '@/lib/db/queries/use-up';
import type { Database } from '@/lib/db/types';
import { USE_UP_COPY } from './words';

type Sb = SupabaseClient<Database>;

/** No signal: nothing was sent. The offline queue only knows list flags, so this change is never queued. */
export class OfflineError extends Error {
  constructor() {
    super(USE_UP_COPY.offlineNeedIt);
    this.name = 'OfflineError';
  }
}

/** "I need it" on a covered row: offline → throws OfflineError and sends nothing; else removes every covering food, then (only if the stored flag is on) calls clearFlag. */
export async function putBack(
  sb: Sb,
  o: { weekId: string; foods: string[]; storedFlag: boolean; offline: boolean },
  clearFlag: () => Promise<void>,
): Promise<void> {
  if (o.offline) throw new OfflineError();
  await removeUseUp(sb, o.weekId, o.foods);
  if (o.storedFlag) await clearFlag();
}
