import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { SearchMeter } from '@/lib/recipes/search/provider';
import { recordUsage } from './usage';

/** A fresh counter for the paid search requests one route call sends. */
export const newMeter = (): SearchMeter => ({ braveCalls: 0, spoonacularCalls: 0 });

/** One `search` usage row per counted request, Brave and Spoonacular, all at once. Throws on the first database error. */
export async function recordSearchCalls(
  sb: SupabaseClient<Database>,
  householdId: string,
  meter: SearchMeter,
): Promise<void> {
  const none = { inputTokens: 0, outputTokens: 0 };
  const calls = [...Array<string>(meter.braveCalls).fill('brave'), ...Array<string>(meter.spoonacularCalls).fill('spoonacular')];
  await Promise.all(calls.map((source) => recordUsage(sb, householdId, 'search', source, none)));
}
