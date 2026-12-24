import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow, Week, WeekMeal } from '@/lib/db/rows';
import { isDay } from '@/lib/week/format';
import type { Day } from '@/lib/domain/weeks';
import { copySides } from '@/lib/db/queries/sides';
import type { Side } from '@/lib/domain/sides';
import { cookNightOf, cookedNights, isLeftover } from '@/lib/domain/leftovers';

type Sb = SupabaseClient<Database>;

const UNIQUE_VIOLATION = '23505';

/** The week row if it exists; never creates one. */
export async function findWeek(sb: Sb, householdId: string, weekStart: string): Promise<Week | null> {
  const { data, error } = await sb
    .from('weeks')
    .select('*')
    .eq('household_id', householdId)
    .eq('week_start', weekStart)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

/**
 * The week, its dinners and their meals in one read (Dec 18 speed pass: the Week screen made five trips one after
 * another), with each dinner's sides; `meals` holds the sides' meals too. Null when the week does not exist yet. A dinner whose meal can't be read keeps its row, like listWeekMeals.
 */
export async function readWeekPlan(
  sb: Sb,
  householdId: string,
  weekStart: string,
): Promise<{ week: Week; weekMeals: WeekMeal[]; meals: MealRow[]; sides: Side[] } | null> {
  const { data, error } = await sb
    .from('weeks')
    .select('*, week_meals(*, meals(*), week_sides(id, meal_id, created_at, meals(*)))')
    .eq('household_id', householdId)
    .eq('week_start', weekStart)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { week_meals: rows, ...week } = data as unknown as Week & {
    week_meals: (WeekMeal & { meals: MealRow | null; week_sides?: { id: string; meal_id: string; created_at: string; meals: MealRow | null }[] | null })[] | null;
  };
  const weekMeals: WeekMeal[] = [];
  const meals = new Map<string, MealRow>();
  const sides: Side[] = [];
  for (const { meals: meal, week_sides: beside, ...row } of rows ?? []) {
    weekMeals.push(row);
    if (meal) meals.set(meal.id, meal);
    for (const s of [...(beside ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
      sides.push({ id: s.id, nightId: row.id, mealId: s.meal_id });
      if (s.meals) meals.set(s.meals.id, s.meals);
    }
  }
  return { week: week as Week, weekMeals, meals: [...meals.values()], sides };
}

/** A week's id and how many dinners it has, counted by the database; null when there is no such week. */
export async function readWeekCount(sb: Sb, householdId: string, weekStart: string): Promise<{ id: string; count: number } | null> {
  const { data, error } = await sb
    .from('weeks')
    .select('id, week_meals(count)')
    .eq('household_id', householdId)
    .eq('week_start', weekStart)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const counted = (data as unknown as { id: string; week_meals: { count: number }[] | null }).week_meals;
  return { id: data.id, count: counted?.[0]?.count ?? 0 };
}

/** The week row, created on first use. Two phones opening a new week at once both get the same row. */
export async function getOrCreateWeek(sb: Sb, householdId: string, weekStart: string): Promise<Week> {
  const existing = await findWeek(sb, householdId, weekStart);
  if (existing) return existing;
  const { data, error } = await sb
    .from('weeks')
    .insert({ household_id: householdId, week_start: weekStart })
    .select()
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      const again = await findWeek(sb, householdId, weekStart);
      if (again) return again;
    }
    throw new Error(error.message);
  }
  return data;
}

/** The week's start date (YYYY-MM-DD), read by id; the usual lunchboxes rotate by it. */
export async function readWeekStart(sb: Sb, weekId: string): Promise<string> {
  const { data, error } = await sb.from('weeks').select('week_start').eq('id', weekId).single();
  if (error) throw new Error(error.message);
  return data.week_start;
}

export async function listWeekMeals(sb: Sb, weekId: string): Promise<WeekMeal[]> {
  const { data, error } = await sb.from('week_meals').select('*').eq('week_id', weekId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Adds one to each meal's made-count. Not atomic, and a slightly-off count is harmless. */
export async function bumpTimesPlanned(sb: Sb, mealIds: string[]): Promise<void> {
  const counts = new Map<string, number>();
  for (const id of mealIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (counts.size === 0) return;
  const { data, error } = await sb.from('meals').select('id, times_planned').in('id', [...counts.keys()]);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    const { error: upErr } = await sb
      .from('meals')
      .update({ times_planned: row.times_planned + (counts.get(row.id) ?? 0) })
      .eq('id', row.id);
    if (upErr) throw new Error(upErr.message);
  }
}

/**
 * Puts a meal on a day (or takes it off with a null meal). Setting the same
 * (week, day, slot) twice keeps one row: the last write wins on every phone.
 */
export async function setWeekMeal(
  sb: Sb,
  weekId: string,
  day: Day,
  slot: string,
  mealId: string | null,
  servingsOverride: number | null = null,
): Promise<void> {
  if (!isDay(day)) throw new Error('Unknown day');

  const { data: week, error: weekErr } = await sb
    .from('weeks')
    .select('household_id, households!inner(slots)')
    .eq('id', weekId)
    .single();
  if (weekErr) throw new Error(weekErr.message);
  const slots = (week.households as unknown as { slots: string[] }).slots;
  if (!slots.includes(slot)) throw new Error('Unknown meal slot');

  if (mealId === null) {
    const { error } = await sb.from('week_meals').delete().eq('week_id', weekId).eq('day', day).eq('slot', slot);
    if (error) throw new Error(error.message);
    return;
  }

  const { data: current, error: curErr } = await sb
    .from('week_meals')
    .select('meal_id')
    .eq('week_id', weekId)
    .eq('day', day)
    .eq('slot', slot)
    .maybeSingle();
  if (curErr) throw new Error(curErr.message);

  const { error } = await sb.from('week_meals').upsert(
    {
      household_id: week.household_id,
      week_id: weekId,
      day,
      slot,
      meal_id: mealId,
      servings_override: servingsOverride,
      leftover_of: null,
    },
    { onConflict: 'week_id,day,slot' },
  );
  if (error) throw new Error(error.message);
  if (current?.meal_id !== mealId) await bumpTimesPlanned(sb, [mealId]);
}

/** The chosen night got a dinner first (unique violation). */
export class NightTakenError extends Error {
  constructor() {
    super('That night already has a dinner');
    this.name = 'NightTakenError';
  }
}

/** The database refused the link: the other phone un-doubled, moved or removed the cooking night. */
export class DinnerChangedError extends Error {
  constructor() {
    super('That dinner changed on the other phone. Try again.');
    this.name = 'DinnerChangedError';
  }
}

/** The row to change is no longer there. */
export class DinnerGoneError extends Error {
  constructor() {
    super('That dinner is gone.');
    this.name = 'DinnerGoneError';
  }
}

const CHECK_VIOLATION = '23514';
const ONE_LEFTOVER_INDEX = 'week_meals_one_leftover';

type WriteError = { message: string; code?: string };

const fail = (error: { message: string }): never => {
  throw new Error(error.message);
};

/** The errors a leftovers write can answer with, in the words the screens use. */
function failWrite(error: WriteError): never {
  if (error.code === UNIQUE_VIOLATION) throw new NightTakenError();
  if (error.code === CHECK_VIOLATION) throw new DinnerChangedError();
  throw new Error(error.message);
}

/**
 * Doubles the cooking night, then sets, moves or clears its leftovers night. `servings` comes from
 * doubleServings(). The double is written first on purpose: if the second write fails the week says
 * "Cooking double / No leftovers night", which is true and which Change repairs. The reverse order
 * could leave a leftovers night with a single batch. The amount is written before the leftovers night is
 * kept or added, so "cook double again" with a lower amount (someone left the household) cannot drop it:
 * the database drops a leftovers night only when its cooking night is lowered while the night is there,
 * and we re-add it in this same call.
 */
export async function cookDouble(sb: Sb, cook: WeekMeal, servings: number, leftoverDay: Day | null): Promise<void> {
  if (cook.leftover_of) throw new Error('A leftovers night cannot be doubled');
  // Twice nothing is nothing: an empty household has no amount to double, and 0 would read as a leftovers night.
  if (!(servings > 0)) throw new Error('Cook double needs more than 0 servings');
  const { data: done, error: upErr } = await sb
    .from('week_meals')
    .update({ servings_override: servings })
    .eq('id', cook.id)
    .select('id');
  if (upErr) fail(upErr);
  if (!done || done.length === 0) throw new DinnerGoneError();

  const readRow = async () => {
    const { data, error } = await sb.from('week_meals').select('*').eq('leftover_of', cook.id).maybeSingle();
    if (error) fail(error);
    return data;
  };
  const row = await readRow();

  if (leftoverDay === null) {
    if (!row) return;
    const { error } = await sb.from('week_meals').delete().eq('id', row.id);
    if (error) fail(error);
    return;
  }

  const moveTo = async (id: string): Promise<void> => {
    const { data, error } = await sb.from('week_meals').update({ day: leftoverDay }).eq('id', id).select('id');
    if (error) failWrite(error);
    if (!data || data.length === 0) throw new DinnerGoneError();
  };

  // An insert or an update, never an upsert, so it cannot replace a dinner.
  if (row) {
    if (row.day !== leftoverDay) await moveTo(row.id);
    return;
  }
  const { error } = await sb.from('week_meals').insert({
    household_id: cook.household_id,
    week_id: cook.week_id,
    day: leftoverDay,
    slot: cook.slot,
    meal_id: cook.meal_id,
    servings_override: 0,
    leftover_of: cook.id,
  });
  if (!error) return;
  if (error.code === UNIQUE_VIOLATION && error.message.includes(ONE_LEFTOVER_INDEX)) {
    // The other phone added its leftovers night first: last tap wins, so move that one here.
    const other = await readRow();
    if (other) {
      if (other.day !== leftoverDay) await moveTo(other.id);
      return;
    }
  }
  failWrite(error);
}

export async function moveLeftover(sb: Sb, leftoverId: string, day: Day): Promise<void> {
  const { data, error } = await sb.from('week_meals').update({ day }).eq('id', leftoverId).select('id');
  if (error) failWrite(error);
  if (!data || data.length === 0) throw new DinnerGoneError();
}

/**
 * Puts a cooking night back to the usual amount in one write. The database's tidy trigger (0020) deletes its leftovers
 * night in the same statement, so there is no half-done state: either both change or neither does. No row changed
 * means the other phone took the dinner off.
 */
async function clearDouble(sb: Sb, cookId: string): Promise<void> {
  const { data, error } = await sb.from('week_meals').update({ servings_override: null }).eq('id', cookId).select('id');
  if (error) fail(error);
  if (!data || data.length === 0) throw new DinnerGoneError();
}

/** Takes a leftovers night off by putting its cooking night back to the usual amount. */
/**
 * Moves a planned dinner to an open night, with its servings and its leftovers link. Never over another dinner: the
 * week holds one row a night, so a night taken meanwhile fails as NightTakenError.
 */
export async function moveDinner(sb: Sb, weekMealId: string, day: Day): Promise<void> {
  if (!isDay(day)) throw new Error('Unknown day');
  const { data, error } = await sb.from('week_meals').update({ day }).eq('id', weekMealId).select('id');
  if (error) failWrite(error);
  if (!data || data.length === 0) throw new DinnerGoneError();
}

export async function removeLeftover(sb: Sb, leftover: WeekMeal): Promise<void> {
  if (!leftover.leftover_of) throw new Error('Not a leftovers night');
  await clearDouble(sb, leftover.leftover_of);
}

/** Back to the usual amount; any leftovers night comes off with it. */
export async function usualAmount(sb: Sb, cook: WeekMeal): Promise<void> {
  await clearDouble(sb, cook.id);
}

/** A dinner that copyWeek added, enough to take it off again. */
export interface CopiedDinner {
  id: string;
  mealId: string;
}

/**
 * Copies one week's dinners into the open nights of another, on `days` only (the nights still ahead). A dinner already
 * planned is never replaced: rows are only added, and the database skips a night the other phone filled first.
 * A doubled dinner keeps its leftovers night, linked to the new cooking row, when both nights are open; without its
 * leftovers night it goes back to the usual amount. Returns the cooked dinners it added.
 */
export async function copyWeek(sb: Sb, fromWeekId: string, toWeekId: string, days: readonly string[]): Promise<CopiedDinner[]> {
  const [from, to] = await Promise.all([listWeekMeals(sb, fromWeekId), listWeekMeals(sb, toWeekId)]);
  const key = (m: { day: string; slot: string }): string => `${m.day}/${m.slot}`;
  const taken = new Set(to.map(key));
  const free = (m: WeekMeal): boolean => days.includes(m.day) && !taken.has(key(m));

  const cooked = cookedNights(from).filter(free);
  if (cooked.length === 0) return [];
  const leftovers = from.filter((m) => isLeftover(m) && free(m));
  const { data, error } = await sb
    .from('week_meals')
    .upsert(
      cooked.map((m) => {
        const had = from.some((l) => l.leftover_of === m.id);
        const kept = leftovers.some((l) => l.leftover_of === m.id);
        return {
          household_id: m.household_id,
          week_id: toWeekId,
          day: m.day,
          slot: m.slot,
          meal_id: m.meal_id,
          servings_override: had && !kept ? null : m.servings_override,
          leftover_of: null,
        };
      }),
      { onConflict: 'week_id,day,slot', ignoreDuplicates: true },
    )
    .select('id, day, slot, meal_id');
  if (error) fail(error);
  const added = data ?? [];
  const ids = new Map(added.map((r) => [key(r), r.id]));

  const linked = leftovers.flatMap((l) => {
    const cook = cookNightOf(from, l);
    // A leftovers night needs a cooking night that is doubled (the database refuses it otherwise).
    const cookId = cook && cook.servings_override !== null ? ids.get(key(cook)) : undefined;
    return cookId
      ? [{ household_id: l.household_id, week_id: toWeekId, day: l.day, slot: l.slot, meal_id: l.meal_id, servings_override: 0, leftover_of: cookId }]
      : [];
  });
  if (linked.length > 0) {
    const { error: linkErr } = await sb.from('week_meals').upsert(linked, { onConflict: 'week_id,day,slot', ignoreDuplicates: true });
    if (linkErr) {
      // Half a copy is worse than none: take the new dinners off again, so trying once more starts clean.
      await sb.from('week_meals').delete().in('id', added.map((r) => r.id));
      fail(linkErr);
    }
  }

  // The sides come along. Without them the dinners still stand, and a side is two taps to add back.
  const nights = new Map(cooked.flatMap((m): [string, string][] => { const to = ids.get(key(m)); return to ? [[m.id, to]] : []; }));
  await copySides(sb, fromWeekId, nights).catch(() => {});

  // A made-count that is slightly off is harmless, and the dinners are already in: never report the copy as failed for it.
  await bumpTimesPlanned(sb, added.map((r) => r.meal_id)).catch(() => {});
  return added.map((r) => ({ id: r.id, mealId: r.meal_id }));
}

/** Takes off the dinners copyWeek added (leftovers nights go with them), except a night changed to another meal since. */
export async function undoCopy(sb: Sb, added: readonly CopiedDinner[]): Promise<void> {
  const done = await Promise.all(added.map((a) => sb.from('week_meals').delete().eq('id', a.id).eq('meal_id', a.mealId)));
  for (const { error } of done) if (error) fail(error);
}
