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
export const PLAN_COLUMNS =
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
  /** Rows this call inserted. Only these can be undone. */
  added: { id: string; day: Day; mealId: string }[];
  /** Nights holding another dinner (or this one doubled or as leftovers); left alone. */
  skipped: Day[];
  /** Nights that already held this same meal at the usual amount. We cannot prove we put it there, so Undo never touches them. */
  alreadyPlanned: Day[];
}

/**
 * The insert went in, but reading the taken nights back did not finish (the read failed, or a night changed mid-save).
 * `result` holds what is known: the rows this call inserted, which Undo can take off, and the nights found so far.
 * A retry is safe: the insert never replaces.
 */
export class AddUnfinishedError extends Error {
  constructor(
    message: string,
    readonly result: AddResult,
  ) {
    super(message);
    this.name = 'AddUnfinishedError';
  }
}

interface HeldRow {
  id: string;
  day: string;
  meal_id: string;
  servings_override: number | null;
  leftover_of: string | null;
}

/** Inserts dinners on nights still empty; never replaces. A night already holding the same meal at the usual amount is `alreadyPlanned`, never `added`. */
export async function addWeekMeals(
  sb: Sb,
  o: { householdId: string; weekId: string; slot: string; rows: { day: Day; mealId: string }[] },
): Promise<AddResult> {
  const days = o.rows.map((r) => r.day);
  if (days.some((d) => !isDay(d))) throw new Error('Unknown day');
  if (new Set(days).size !== days.length) throw new Error('One dinner per night');
  if (o.rows.length === 0) return { added: [], skipped: [], alreadyPlanned: [] };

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
  const already = new Set<string>();
  let vanished = false;
  let readFailed: string | null = null;
  if (missing.length > 0) {
    const { data: held, error: readErr } = await sb
      .from('week_meals')
      .select('id, day, meal_id, servings_override, leftover_of')
      .eq('week_id', o.weekId)
      .eq('slot', o.slot)
      .in('day', missing);
    if (readErr) readFailed = readErr.message;
    const heldByDay = new Map(((held ?? []) as HeldRow[]).map((h) => [h.day, h]));
    for (const day of readErr ? [] : missing) {
      const h = heldByDay.get(day);
      // The insert was refused because the night is taken, so a row is expected; none means it changed mid-save.
      if (!h) vanished = true;
      // The same dinner is already there: maybe ours from a lost answer, maybe planned by hand. Never offered to Undo.
      else if (h.meal_id === wanted.get(day) && h.servings_override === null && h.leftover_of === null) already.add(day);
      else skipped.push(day);
    }
  }

  // Only meals this call inserted; a failed bump never fails the add.
  try {
    await bumpTimesPlanned(sb, fresh);
  } catch (e) {
    console.error('times_planned bump failed', e instanceof Error ? e.message : String(e));
  }

  const added = days.map((d) => byDay.get(d)).filter((a) => a !== undefined);
  const result: AddResult = { added, skipped, alreadyPlanned: days.filter((d) => already.has(d)) };
  // Rows may have gone in: the error carries them, so they are said and can be undone (M2).
  if (readFailed !== null) throw new AddUnfinishedError(readFailed, result);
  if (vanished) throw new AddUnfinishedError('A night changed while saving. Try again.', result);
  return result;
}

export interface UndoResult {
  removed: Day[];
  /** Left alone: another dinner is on that night now, or it was doubled. */
  kept: Day[];
  /** The delete errored; that dinner may still be there. */
  failed: Day[];
}

/** Undo did not finish. `result` says which nights were removed, kept and failed, so the screen can say so. */
export class UndoFailedError extends Error {
  constructor(
    message: string,
    readonly result: UndoResult,
  ) {
    super(message);
    this.name = 'UndoFailedError';
  }
}

/**
 * Undo: deletes only rows still holding the meal that was added, at the usual amount. `kept` are the days it left alone.
 * Every night is tried even after one fails; any failure throws an UndoFailedError that carries the whole result.
 */
export async function removeWeekMeals(sb: Sb, added: AddResult['added']): Promise<UndoResult> {
  const result: UndoResult = { removed: [], kept: [], failed: [] };
  let firstError: string | null = null;
  for (const a of added) {
    const { data, error } = await sb
      .from('week_meals')
      .delete()
      .eq('id', a.id)
      .eq('meal_id', a.mealId)
      .is('servings_override', null)
      .select('id');
    if (error) {
      result.failed.push(a.day);
      firstError ??= error.message;
    } else if (data && data.length > 0) result.removed.push(a.day);
    // No row back: another dinner is on that night now, or it was doubled. Leave it. times_planned is not lowered.
    else result.kept.push(a.day);
  }
  if (firstError !== null) throw new UndoFailedError(firstError, result);
  return result;
}
