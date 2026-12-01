// "+" on a dinner that uses them: the next open night, chosen at the tap, with the allergy warning first.
import type { SupabaseClient } from '@supabase/supabase-js';
import { listPeople } from '@/lib/db/queries/household';
import { getMeals, toMeal } from '@/lib/db/queries/meals';
import { AddUnfinishedError, addWeekMeals } from '@/lib/db/queries/plan';
import type { WeekMeal } from '@/lib/db/rows';
import type { Database } from '@/lib/db/types';
import { mealFlags, type Flag } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';
import { dinnerDate, type Day } from '@/lib/domain/weeks';
import { openNights } from '@/lib/plan/inputs';
import type { PlanOutcome } from './words';

type Sb = SupabaseClient<Database>;

/** The first night from `today` on with nothing in `slot`, or null. */
export function nextOpen(o: { days: Day[]; weekStart: string; today: string; weekMeals: WeekMeal[]; slot: string }): Day | null {
  return openNights(o)[0] ?? null;
}

/** A stable signature of the allergy flags: person ids, allergy and foods found, sorted. "" for none. */
export function flagsKey(flags: Flag[]): string {
  return flags
    .map((f) => JSON.stringify([f.kind, f.food, [...f.people.map((p) => p.id)].sort(), [...f.found].sort()]))
    .sort()
    .join('|');
}

export type NightResult =
  | { outcome: PlanOutcome }
  | { outcome: 'warn'; flags: Flag[]; people: Person[]; key: string };

/** "+": re-reads the meal and the people fresh. With allergy flags whose key is not `acknowledged` → 'warn' and nothing written. Never writes a night before `today`. Throws only on a failed read or write. */
export async function addToNextNight(
  sb: Sb,
  o: { householdId: string; weekId: string; weekStart: string; today: string; slot: string; day: Day; mealId: string; acknowledged?: string },
): Promise<NightResult> {
  if (dinnerDate(o.weekStart, o.day) < o.today) return { outcome: 'passed' };

  const [rows, people] = await Promise.all([getMeals(sb, [o.mealId]), listPeople(sb, o.householdId)]);
  const row = rows.find((r) => r.id === o.mealId);
  if (!row) return { outcome: 'gone' };

  // Allergies only: a won't-eat food never stops the add.
  const flags = mealFlags(toMeal(row), people).filter((f) => f.kind === 'allergy');
  const key = flagsKey(flags);
  // The warning the person saw must be the one that holds now: one that grew in the meantime is shown again.
  if (flags.length > 0 && key !== o.acknowledged) return { outcome: 'warn', flags, people, key };

  try {
    const r = await addWeekMeals(sb, { householdId: o.householdId, weekId: o.weekId, slot: o.slot, rows: [{ day: o.day, mealId: o.mealId }] });
    if (r.added.length > 0) return { outcome: 'added' };
    if (r.alreadyPlanned.includes(o.day)) return { outcome: 'already' };
    if (r.skipped.includes(o.day)) return { outcome: 'taken' };
    throw new Error('That didn’t save.');
  } catch (e) {
    // The insert went in and only the read-back failed: the dinner is on the night.
    if (e instanceof AddUnfinishedError && e.result.added.some((a) => a.day === o.day && a.mealId === o.mealId)) return { outcome: 'added' };
    throw e;
  }
}
