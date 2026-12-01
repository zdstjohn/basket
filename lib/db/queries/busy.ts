import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { busyChoice, cleanDays, withChoice, type BusyChoice } from '@/lib/domain/busy';
import type { Day } from '@/lib/domain/weeks';

type Sb = SupabaseClient<Database>;
export interface BusyLists {
  every: Day[];
  thisWeek: Day[];
}

/** Both lists, read fresh and cleaned. */
export async function readBusy(sb: Sb, householdId: string, weekId: string): Promise<BusyLists> {
  const [h, w] = await Promise.all([
    sb.from('households').select('busy_days').eq('id', householdId).single(),
    sb.from('weeks').select('busy_days').eq('id', weekId).single(),
  ]);
  if (h.error) throw new Error(h.error.message);
  if (w.error) throw new Error(w.error.message);
  return { every: cleanDays(h.data?.busy_days), thisWeek: cleanDays(w.data?.busy_days) };
}

const NOT_SAVED = 'That didn’t save.';

const same = (a: Day[], b: Day[]): boolean => a.length === b.length && a.every((d, i) => d === b[i]);

/**
 * Reads both lists fresh, applies the choice and writes only the list that changed. Returns the lists as written, and
 * whether anything was.
 * When both change, the list that gains the day is written first, so a failure between the two leaves the night busy.
 */
async function applyChoice(sb: Sb, householdId: string, weekId: string, day: Day, choice: BusyChoice): Promise<{ lists: BusyLists; wrote: boolean }> {
  const before = await readBusy(sb, householdId, weekId);
  const after = withChoice(before.every, before.thisWeek, day, choice);
  const writes: { gains: boolean; run: () => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> }[] = [];
  if (!same(before.every, after.every)) {
    writes.push({
      gains: after.every.includes(day),
      run: () => sb.from('households').update({ busy_days: after.every }).eq('id', householdId).select('id'),
    });
  }
  if (!same(before.thisWeek, after.thisWeek)) {
    writes.push({
      gains: after.thisWeek.includes(day),
      run: () => sb.from('weeks').update({ busy_days: after.thisWeek }).eq('id', weekId).select('id'),
    });
  }
  if (writes.length === 0) return { lists: after, wrote: false };
  writes.sort((a, b) => Number(b.gains) - Number(a.gains));
  for (const w of writes) {
    const { data, error } = await w.run();
    if (error) throw new Error(error.message);
    // Row-level security turns a write it refuses into an update of no rows, not an error: that did not save either.
    if (!data || data.length === 0) throw new Error(NOT_SAVED);
  }
  return { lists: after, wrote: true };
}

/**
 * Sets one night's choice and returns both lists as the database then has them. Each list is read, changed and
 * written whole, so another phone writing the same list at the same moment can undo this tap: the lists are read
 * again once, the choice is applied once more if it did not hold, and if it still does not hold that is an error.
 */
export async function setBusyChoice(sb: Sb, householdId: string, weekId: string, day: Day, choice: BusyChoice): Promise<BusyLists> {
  const first = await applyChoice(sb, householdId, weekId, day, choice);
  if (!first.wrote) return first.lists;
  const holds = (l: BusyLists): boolean => busyChoice(day, l.every, l.thisWeek) === choice;
  const check = await readBusy(sb, householdId, weekId);
  if (holds(check)) return check;
  await applyChoice(sb, householdId, weekId, day, choice);
  const again = await readBusy(sb, householdId, weekId);
  if (holds(again)) return again;
  throw new Error(NOT_SAVED);
}
