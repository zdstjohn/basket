import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';

type Sb = SupabaseClient<Database>;

const NOT_SAVED = 'That didn’t save.';

/** This week's foods, oldest first (created_at, then id). */
export async function listUseUp(sb: Sb, weekId: string): Promise<string[]> {
  const { data, error } = await sb.from('week_use_up').select('food').eq('week_id', weekId).order('created_at').order('id');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.food);
}

/** 23505 → 'there'; 23514 whose message has 'use_up_full' → 'full'; any other error throws; no row back throws "That didn’t save.". */
export async function addUseUp(sb: Sb, o: { householdId: string; weekId: string; food: string }): Promise<'added' | 'there' | 'full'> {
  const { data, error } = await sb
    .from('week_use_up')
    .insert({ household_id: o.householdId, week_id: o.weekId, food: o.food })
    .select('id');
  if (error) {
    if (error.code === '23505') return 'there';
    if (error.code === '23514' && error.message.includes('use_up_full')) return 'full';
    throw new Error(error.message);
  }
  // Row-level security turns an insert it refuses into no row, not an error: that did not save either.
  if (!data || data.length === 0) throw new Error(NOT_SAVED);
  return 'added';
}

/**
 * Deletes these foods, one delete per food matched whole with `eq` (PostgREST's `in` list cannot carry a
 * food with a double quote in it). A food not deleted is read back the same way: still there → throws
 * "That didn’t save."; gone (the other phone took it off) → fine.
 */
export async function removeUseUp(sb: Sb, weekId: string, foods: string[]): Promise<void> {
  if (foods.length === 0) return;
  const deletes = await Promise.all(
    foods.map((food) => sb.from('week_use_up').delete().eq('week_id', weekId).eq('food', food).select('food')),
  );
  const missed: string[] = [];
  deletes.forEach(({ data, error }, i) => {
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) missed.push(foods[i]);
  });
  if (missed.length === 0) return;
  const backs = await Promise.all(
    missed.map((food) => sb.from('week_use_up').select('food').eq('week_id', weekId).eq('food', food)),
  );
  for (const back of backs) {
    if (back.error) throw new Error(back.error.message);
    if ((back.data ?? []).length > 0) throw new Error(NOT_SAVED);
  }
}
