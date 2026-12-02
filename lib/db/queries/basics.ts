import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/db/types';
import type { BasicRow } from '@/lib/db/rows';
import { cleanPicks, type Basic, type BasicSlot, type Pick } from '@/lib/domain/basics';
import { cleanDays } from '@/lib/domain/busy';
import type { Day } from '@/lib/domain/weeks';

type Sb = SupabaseClient<Database>;

const NOT_SAVED = 'That didn’t save.';

/** A row as the app uses it: days and picks judged entry by entry, so junk in the database cannot reach the screen. */
export function toBasic(row: BasicRow): Basic {
  return {
    id: row.id,
    slot: row.slot === 'lunch' ? 'lunch' : 'breakfast',
    personId: row.person_id ?? null,
    days: cleanDays(row.days),
    picks: cleanPicks(row.picks),
  };
}

/** The breakfast first, then the lunchboxes oldest first (created_at, then id). */
export async function listBasics(sb: Sb, householdId: string): Promise<Basic[]> {
  const { data, error } = await sb
    .from('basics')
    .select('*')
    .eq('household_id', householdId)
    .order('created_at')
    .order('id');
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const breakfast = rows.filter((r) => r.slot === 'breakfast');
  const lunches = rows.filter((r) => r.slot !== 'breakfast');
  return [...breakfast, ...lunches].map(toBasic);
}

/**
 * Saves one basic: the breakfast (one a household) or a person's lunchbox (one a person). Finds the row, then updates it
 * by id or inserts. If the other phone inserted first (23505), the row is read again and updated: the last Save wins.
 * Row-level security turns a write it refuses into no row, not an error: that did not save either.
 */
export async function saveBasic(
  sb: Sb,
  householdId: string,
  b: { slot: BasicSlot; personId: string | null; days: Day[]; picks: Pick[] },
): Promise<Basic> {
  const personId = b.slot === 'breakfast' ? null : b.personId;
  // Picks are plain data (strings, numbers, lists), so they are Json; the interface type just has no index signature.
  const values = { days: cleanDays(b.days), picks: cleanPicks(b.picks) as unknown as Json };

  const find = async (): Promise<string | null> => {
    let q = sb.from('basics').select('id').eq('household_id', householdId);
    q = b.slot === 'breakfast' ? q.eq('slot', 'breakfast') : q.eq('person_id', personId as string);
    const { data, error } = await q.maybeSingle();
    if (error) throw new Error(error.message);
    return data?.id ?? null;
  };
  const update = async (id: string): Promise<Basic> => {
    const { data, error } = await sb.from('basics').update(values).eq('id', id).eq('household_id', householdId).select('*');
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error(NOT_SAVED);
    return toBasic(data[0]);
  };

  const existing = await find();
  if (existing) return update(existing);

  const { data, error } = await sb
    .from('basics')
    .insert({ household_id: householdId, slot: b.slot, person_id: personId, ...values })
    .select('*');
  if (error) {
    if (error.code !== '23505') throw new Error(error.message);
    const raced = await find();
    if (!raced) throw new Error(NOT_SAVED);
    return update(raced);
  }
  if (!data || data.length === 0) throw new Error(NOT_SAVED);
  return toBasic(data[0]);
}

/** This week's days off, read fresh and cleaned. */
export async function readDaysOff(sb: Sb, weekId: string): Promise<Day[]> {
  const { data, error } = await sb.from('weeks').select('days_off').eq('id', weekId).single();
  if (error) throw new Error(error.message);
  return cleanDays(data?.days_off);
}

async function writeDay(sb: Sb, weekId: string, day: Day, off: boolean): Promise<void> {
  const before = await readDaysOff(sb, weekId);
  const after = cleanDays(off ? [...before, day] : before.filter((d) => d !== day));
  if (after.length === before.length && after.every((d, i) => d === before[i])) return;
  const { data, error } = await sb.from('weeks').update({ days_off: after }).eq('id', weekId).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error(NOT_SAVED);
}

/**
 * Turns one day off or on and returns the list as the database then has it. The list is read, changed and written whole,
 * so another phone writing it at the same moment can undo this tap: it is read again once, the tap is applied once more
 * if it did not hold, and if it still does not hold that is an error.
 */
export async function setDayOff(sb: Sb, weekId: string, day: Day, off: boolean): Promise<Day[]> {
  await writeDay(sb, weekId, day, off);
  const holds = (l: Day[]): boolean => l.includes(day) === off;
  const check = await readDaysOff(sb, weekId);
  if (holds(check)) return check;
  await writeDay(sb, weekId, day, off);
  const again = await readDaysOff(sb, weekId);
  if (holds(again)) return again;
  throw new Error(NOT_SAVED);
}

/** The household's meal slots, read fresh. A null (never set) is ['dinner']. */
export async function readSlots(sb: Sb, householdId: string): Promise<string[]> {
  const { data, error } = await sb.from('households').select('slots').eq('id', householdId).single();
  if (error) throw new Error(error.message);
  return data?.slots ?? ['dinner'];
}
