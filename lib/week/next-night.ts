import type { SupabaseClient } from '@supabase/supabase-js';
import { addWeekMeals } from '@/lib/db/queries/plan';
import { getOrCreateWeek, listWeekMeals } from '@/lib/db/queries/weeks';
import type { Household } from '@/lib/db/rows';
import type { Database } from '@/lib/db/types';
import { daysOfWeek, todayIn, type Day } from '@/lib/domain/weeks';
import { openNights } from '@/lib/plan/inputs';
import { nextWeekStart, thisWeekStart } from '@/lib/week/pick';

/**
 * Puts a meal on the first open night from tonight on, this week's or, once those are full, next week's. Never on a
 * night that has passed, and never over a dinner another phone just put there (it takes the next night instead).
 * Null when both weeks are full.
 */
export async function addToNextOpenNight(
  sb: SupabaseClient<Database>,
  household: Pick<Household, 'id' | 'week_start' | 'time_zone' | 'slots'>,
  mealId: string,
  now: Date = new Date(),
): Promise<{ day: Day; next: boolean } | null> {
  const slot = household.slots[0] ?? 'dinner';
  const days = daysOfWeek(household.week_start as Day);
  const today = todayIn(household.time_zone, now);
  for (const next of [false, true]) {
    const weekStart = next ? nextWeekStart(household, now) : thisWeekStart(household, now);
    const week = await getOrCreateWeek(sb, household.id, weekStart);
    // One try per night is enough: each lost race fills a night.
    for (let i = 0; i <= days.length; i++) {
      const weekMeals = await listWeekMeals(sb, week.id);
      const [day] = openNights({ days, weekStart, today, weekMeals, slot });
      if (!day) break;
      if (i === days.length) throw new Error('No night stayed open');
      const r = await addWeekMeals(sb, { householdId: household.id, weekId: week.id, slot, rows: [{ day, mealId }] });
      if (!r.skipped.includes(day)) return { day, next };
    }
  }
  return null;
}
