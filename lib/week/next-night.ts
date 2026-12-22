import type { SupabaseClient } from '@supabase/supabase-js';
import { addWeekMeals } from '@/lib/db/queries/plan';
import { getOrCreateWeek, listWeekMeals } from '@/lib/db/queries/weeks';
import type { Household } from '@/lib/db/rows';
import type { Database } from '@/lib/db/types';
import { daysOfWeek, todayIn, weekStartFor, type Day } from '@/lib/domain/weeks';
import { openNights } from '@/lib/plan/inputs';

/**
 * Puts a meal on this week's first open night from tonight on, never on one that has passed, and never over a dinner
 * another phone just put there (it takes the next night instead). Null when every night left has a dinner.
 */
export async function addToNextOpenNight(
  sb: SupabaseClient<Database>,
  household: Pick<Household, 'id' | 'week_start' | 'time_zone' | 'slots'>,
  mealId: string,
  now: Date = new Date(),
): Promise<Day | null> {
  const slot = household.slots[0] ?? 'dinner';
  const weekStart = weekStartFor(now, household.week_start as Day, household.time_zone);
  const days = daysOfWeek(household.week_start as Day);
  const week = await getOrCreateWeek(sb, household.id, weekStart);
  // One try per night is enough: each lost race fills a night.
  for (let i = 0; i < days.length; i++) {
    const weekMeals = await listWeekMeals(sb, week.id);
    const [day] = openNights({ days, weekStart, today: todayIn(household.time_zone, now), weekMeals, slot });
    if (!day) return null;
    const r = await addWeekMeals(sb, { householdId: household.id, weekId: week.id, slot, rows: [{ day, mealId }] });
    if (!r.skipped.includes(day)) return day;
  }
  throw new Error('No night stayed open');
}
