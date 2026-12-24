import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow } from '@/lib/db/rows';
import { saveMeal } from '@/lib/db/queries/meals';
import type { QuickSide, Side } from '@/lib/domain/sides';

type Sb = SupabaseClient<Database>;

const UNIQUE_VIOLATION = '23505';
const NIGHT_GONE = '23503';

/** The dinner the side was for is no longer there. */
export class NightGoneError extends Error {
  constructor() {
    super('That dinner is gone.');
    this.name = 'NightGoneError';
  }
}

/** Every side in a week, oldest first. */
export async function listSides(sb: Sb, weekId: string): Promise<Side[]> {
  const { data, error } = await sb
    .from('week_sides')
    .select('id, week_meal_id, meal_id, week_meals!inner(week_id)')
    .eq('week_meals.week_id', weekId)
    .order('created_at')
    .order('id');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ id: r.id, nightId: r.week_meal_id, mealId: r.meal_id }));
}

/** Puts these meals beside a night's dinner. One already there stays as it is, so trying again is safe. */
export async function addSides(sb: Sb, householdId: string, nightId: string, mealIds: string[]): Promise<void> {
  // One at a time, so they keep the order they were picked in: rows written together share their created_at.
  for (const meal_id of new Set(mealIds)) {
    const { error } = await sb
      .from('week_sides')
      .upsert({ household_id: householdId, week_meal_id: nightId, meal_id }, { onConflict: 'week_meal_id,meal_id', ignoreDuplicates: true });
    if (error?.code === NIGHT_GONE) throw new NightGoneError();
    if (error) throw new Error(error.message);
  }
}

export async function removeSide(sb: Sb, sideId: string): Promise<void> {
  const { error } = await sb.from('week_sides').delete().eq('id', sideId);
  if (error) throw new Error(error.message);
}

/** The household's own copy of a quick side, saved the first time it is used and found again after that. */
export async function quickSideMeal(sb: Sb, householdId: string, side: QuickSide): Promise<string> {
  const find = async (): Promise<string | null> => {
    const { data, error } = await sb.from('meals').select('id').eq('household_id', householdId).eq('side_key', side.key).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.id ?? null;
  };
  const held = await find();
  if (held) return held;
  try {
    const row: MealRow = await saveMeal(sb, householdId, {
      name: side.name,
      baseServings: side.servings,
      ingredients: side.ingredients,
      vegSwap: null,
      sourceUrl: null,
      photo: null,
      steps: side.steps,
      totalMinutes: side.minutes,
      method: side.method,
      isFavorite: false,
      isSide: true,
      sideKey: side.key,
    });
    return row.id;
  } catch (e) {
    // The other phone saved it at the same moment: use that one.
    const other = await find();
    if (other) return other;
    throw e;
  }
}

/** Copies the sides of some nights to others (`from` night id → `to` night id). */
export async function copySides(sb: Sb, fromWeekId: string, nights: ReadonlyMap<string, string>): Promise<void> {
  if (nights.size === 0) return;
  const { data, error } = await sb.from('week_sides').select('household_id, week_meal_id, meal_id, week_meals!inner(week_id)').eq('week_meals.week_id', fromWeekId);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).flatMap((r) => {
    const to = nights.get(r.week_meal_id);
    return to ? [{ household_id: r.household_id, week_meal_id: to, meal_id: r.meal_id }] : [];
  });
  if (rows.length === 0) return;
  const { error: writeError } = await sb.from('week_sides').insert(rows);
  if (writeError && writeError.code !== UNIQUE_VIOLATION) throw new Error(writeError.message);
}
