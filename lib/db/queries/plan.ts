import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow } from '@/lib/db/rows';
import type { Day } from '@/lib/domain/weeks';
import { isDay } from '@/lib/week/format';
import { bumpTimesPlanned } from '@/lib/db/queries/weeks';

type Sb = SupabaseClient<Database>;

/**
 * Every `meals` column except `steps` (a planner never needs them, and they are the heaviest).
 * Named, never `*`, so a new column is a choice here rather than an accident.
 */
const PLAN_COLUMNS =
  'id, created_at, household_id, name, base_servings, ingredients, veg_swap, everyone_vegetarian, is_favorite, is_regular, ' +
  'photo_credit, photo_credit_url, photo_path, photo_preview, photo_url, photo_width, source_url, times_planned, ' +
  'facts_checked_at, likes, make_ahead, method, person_changes, rating, rating_count, total_minutes';

// TODO(Task 1): drop this cast once the committed `Database` types carry `meals.is_regular`.
/** A row as read here: no `steps`, and `is_regular` may be missing before phase (c)'s migration. */
type PlanRow = Omit<MealRow, 'steps'> & { is_regular?: boolean | null };

/** Every saved meal that could be planned: favorites and any meal planned before. Named columns, never `steps`. Newest first, at most 500. */
export async function listPlanMeals(sb: Sb, householdId: string): Promise<MealRow[]> {
  const { data, error } = await sb
    .from('meals')
    .select(PLAN_COLUMNS as '*')
    .eq('household_id', householdId)
    .or('is_favorite.eq.true,times_planned.gt.0')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  // Fails closed: anything but a stored `true` is not a regular.
  return ((data ?? []) as unknown as PlanRow[]).map((row) => ({ ...row, is_regular: row.is_regular === true, steps: null }) as MealRow);
}

export interface AddResult {
  added: { id: string; day: Day; mealId: string }[];
  skipped: Day[];
}

interface HeldRow {
  id: string;
  day: string;
  meal_id: string;
  servings_override: number | null;
  leftover_of: string | null;
}

/** Inserts dinners on nights still empty; never replaces. A night already holding the same meal at the usual amount counts as added. */
export async function addWeekMeals(
  sb: Sb,
  o: { householdId: string; weekId: string; slot: string; rows: { day: Day; mealId: string }[] },
): Promise<AddResult> {
  const days = o.rows.map((r) => r.day);
  if (days.some((d) => !isDay(d))) throw new Error('Unknown day');
  if (new Set(days).size !== days.length) throw new Error('One dinner per night');
  if (o.rows.length === 0) return { added: [], skipped: [] };

  // An insert that ignores conflicts on (week_id, day, slot): a planned night is never replaced. Never setWeekMeal.
  const { data: inserted, error } = await sb
    .from('week_meals')
    .upsert(
      o.rows.map((r) => ({
        household_id: o.householdId,
        week_id: o.weekId,
        day: r.day,
        slot: o.slot,
        meal_id: r.mealId,
        servings_override: null,
        leftover_of: null,
      })),
      { onConflict: 'week_id,day,slot', ignoreDuplicates: true },
    )
    .select('id, day, meal_id');
  if (error) throw new Error(error.message);

  const wanted = new Map(o.rows.map((r) => [r.day as string, r.mealId]));
  const byDay = new Map<string, { id: string; day: Day; mealId: string }>();
  const fresh: string[] = [];
  for (const r of inserted ?? []) {
    if (!wanted.has(r.day)) continue;
    byDay.set(r.day, { id: r.id, day: r.day as Day, mealId: r.meal_id });
    fresh.push(r.meal_id);
  }

  const missing = days.filter((d) => !byDay.has(d));
  const skipped: Day[] = [];
  let vanished = false;
  if (missing.length > 0) {
    const { data: held, error: readErr } = await sb
      .from('week_meals')
      .select('id, day, meal_id, servings_override, leftover_of')
      .eq('week_id', o.weekId)
      .eq('slot', o.slot)
      .in('day', missing);
    if (readErr) throw new Error(readErr.message);
    const heldByDay = new Map(((held ?? []) as HeldRow[]).map((h) => [h.day, h]));
    for (const day of missing) {
      const h = heldByDay.get(day);
      // The insert was refused because the night is taken, so a row is expected; none means it changed mid-save.
      if (!h) vanished = true;
      else if (h.meal_id === wanted.get(day) && h.servings_override === null && h.leftover_of === null) {
        // Already ours (a retry after a lost answer): report it so Undo can take it off.
        byDay.set(day, { id: h.id, day, mealId: h.meal_id });
      } else skipped.push(day);
    }
  }

  // Only meals this call inserted; a failed bump never fails the add.
  try {
    await bumpTimesPlanned(sb, fresh);
  } catch (e) {
    console.error('times_planned bump failed', e instanceof Error ? e.message : String(e));
  }

  if (vanished) throw new Error('A night changed while saving. Try again.');

  const added = days.map((d) => byDay.get(d)).filter((a) => a !== undefined);
  return { added, skipped };
}

/** Undo: deletes only rows still holding the meal that was added, at the usual amount. `kept` are the days it left alone. */
export async function removeWeekMeals(sb: Sb, added: AddResult['added']): Promise<{ removed: Day[]; kept: Day[] }> {
  const removed: Day[] = [];
  const kept: Day[] = [];
  for (const a of added) {
    const { data, error } = await sb
      .from('week_meals')
      .delete()
      .eq('id', a.id)
      .eq('meal_id', a.mealId)
      .is('servings_override', null)
      .select('id');
    if (error) throw new Error(error.message);
    // No row back: another dinner is on that night now, or it was doubled. Leave it. times_planned is not lowered.
    if (data && data.length > 0) removed.push(a.day);
    else kept.push(a.day);
  }
  return { removed, kept };
}
