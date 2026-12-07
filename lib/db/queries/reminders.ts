import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { MealRow, PushSubscriptionRow, ReminderPrefsRow } from '@/lib/db/rows';
import { getMeals, prepFor } from '@/lib/db/queries/meals';
import { cleanDone, cleanPrep } from '@/lib/domain/prep';
import { dinnerDate } from '@/lib/domain/weeks';
import type { PrepDinner, Prefs, PushSub } from '@/lib/reminders/due';
import { addDays, isDay } from '@/lib/week/format';

type Sb = SupabaseClient<Database>;

/**
 * The household's dinners on the two dates (today and tomorrow), with what each needs doing ahead and what is done.
 * A week covers seven days from its start, so only weeks starting from six days before the second date up to it can
 * hold either date. Dinners only: slot 'dinner' and not a leftovers night. A meal whose prep was never worked out
 * (null) is worked out here in memory and returned in `unworked`, for the caller to save.
 */
export async function listPrepDinners(
  sb: Sb,
  householdId: string,
  dates: [string, string],
): Promise<{ dinners: PrepDinner[]; unworked: MealRow[] }> {
  const { data: weeks, error: weeksError } = await sb
    .from('weeks')
    .select('id, week_start')
    .eq('household_id', householdId)
    .gte('week_start', addDays(dates[1], -6))
    .lte('week_start', dates[1]);
  if (weeksError) throw new Error(weeksError.message);
  if (!weeks || weeks.length === 0) return { dinners: [], unworked: [] };

  const { data: rows, error: rowsError } = await sb
    .from('week_meals')
    .select('id, week_id, day, meal_id, slot, leftover_of, prep_done')
    .eq('household_id', householdId)
    .in('week_id', weeks.map((w) => w.id))
    .eq('slot', 'dinner')
    .is('leftover_of', null);
  if (rowsError) throw new Error(rowsError.message);

  const start = new Map(weeks.map((w) => [w.id, w.week_start]));
  const wanted = (rows ?? []).flatMap((r) => {
    const weekStart = start.get(r.week_id);
    if (!weekStart || r.slot !== 'dinner' || r.leftover_of !== null || !isDay(r.day)) return [];
    const date = dinnerDate(weekStart, r.day);
    return dates.includes(date) ? [{ r, date }] : [];
  });
  if (wanted.length === 0) return { dinners: [], unworked: [] };

  const meals = await getMeals(sb, [...new Set(wanted.map((w) => w.r.meal_id))]);
  const byId = new Map(meals.map((m) => [m.id, m]));
  const unworked: MealRow[] = [];
  const worked = new Map<string, PrepDinner['prep']>();
  const dinners: PrepDinner[] = [];
  for (const { r, date } of wanted) {
    const meal = byId.get(r.meal_id);
    if (!meal) continue;
    let prep = worked.get(meal.id);
    if (!prep) {
      if (meal.prep === null) {
        prep = prepFor(meal);
        unworked.push(meal);
      } else {
        prep = cleanPrep(meal.prep);
      }
      worked.set(meal.id, prep);
    }
    dinners.push({ weekMealId: r.id, mealId: meal.id, date, name: meal.name, prep, prepDone: cleanDone(r.prep_done) });
  }
  return { dinners, unworked };
}

/** Marks one step done (or not) for the whole household, as the signed-in member. Returns what is now done. */
export async function markPrep(sb: Sb, weekMealId: string, itemId: string, done: boolean): Promise<string[]> {
  const { data, error } = await sb.rpc('prep_mark', { p_week_meal: weekMealId, p_item: itemId, p_done: done });
  if (error) throw new Error(error.message);
  return cleanDone(data);
}

/* ---------------------------------------------------------------- settings and phones */

export const DEFAULT_PREFS: Prefs = { eveningOn: true, eveningTime: '19:30', timedOn: true, quietStart: '21:00', quietEnd: '07:00' };

const hhmm = (t: string): string => t.slice(0, 5);

function toPrefs(r: Pick<ReminderPrefsRow, 'evening_on' | 'evening_time' | 'timed_on' | 'quiet_start' | 'quiet_end'>): Prefs {
  return {
    eveningOn: r.evening_on,
    eveningTime: hhmm(r.evening_time),
    timedOn: r.timed_on,
    quietStart: hhmm(r.quiet_start),
    quietEnd: hhmm(r.quiet_end),
  };
}

/** The signed-in person's reminder settings; the defaults when they have none yet. */
export async function getPrefs(sb: Sb): Promise<Prefs> {
  const { data, error } = await sb.from('reminder_prefs').select('*').maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toPrefs(data) : DEFAULT_PREFS;
}

/** Saves what changed (making the row if there is none) and returns what is saved. */
export async function savePrefs(sb: Sb, patch: Partial<Prefs>): Promise<Prefs> {
  const row: Database['public']['Tables']['reminder_prefs']['Insert'] = {};
  if (patch.eveningOn !== undefined) row.evening_on = patch.eveningOn;
  if (patch.eveningTime !== undefined) row.evening_time = patch.eveningTime;
  if (patch.timedOn !== undefined) row.timed_on = patch.timedOn;
  if (patch.quietStart !== undefined) row.quiet_start = patch.quietStart;
  if (patch.quietEnd !== undefined) row.quiet_end = patch.quietEnd;
  if (Object.keys(row).length === 0) row.updated_at = new Date().toISOString();
  const { data, error } = await sb.from('reminder_prefs').upsert(row, { onConflict: 'user_id' }).select('*').single();
  if (error) throw new Error(error.message);
  return toPrefs(data);
}

/** The signed-in person's linked phones (row-level security shows only their own). */
export async function mySubscriptions(sb: Sb): Promise<PushSubscriptionRow[]> {
  const { data, error } = await sb.from('push_subscriptions').select('*').order('created_at');
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** A plain insert. 'taken' means the endpoint is already linked (to whoever used this phone before). */
export async function saveSubscription(sb: Sb, s: PushSub & { device: 'iphone' | 'android' | 'other' }): Promise<'ok' | 'taken'> {
  const { error } = await sb.from('push_subscriptions').insert(s);
  if (!error) return 'ok';
  if (error.code === '23505') return 'taken';
  throw new Error(error.message);
}

export async function deleteSubscription(sb: Sb, endpoint: string): Promise<void> {
  const { error } = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) throw new Error(error.message);
}
