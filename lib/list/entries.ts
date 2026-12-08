import type { MealRow, WeekMeal } from '@/lib/db/rows';
import { toMeal } from '@/lib/db/queries/meals';
import { cookedNights } from '@/lib/domain/leftovers';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';

/**
 * The one place week rows become things to buy. A leftovers night buys nothing (cookedNights),
 * and a night whose meal did not load is left out too.
 */
export function weekEntries(
  rows: WeekMeal[],
  meals: Map<string, MealRow>,
  slots?: readonly string[],
): { meal: Meal; servings: number | null }[] {
  // A slot that is off buys nothing: rows in it are dropped before leftovers are worked out.
  const on = slots ? rows.filter((r) => slots.includes(r.slot)) : rows;
  return cookedNights(on).flatMap((r) => {
    const row = meals.get(r.meal_id);
    return row ? [{ meal: toMeal(row), servings: r.servings_override === null ? null : Number(r.servings_override) }] : [];
  });
}

/** The days that have a cooked (not leftovers) row in this slot. */
export function plannedDays(rows: WeekMeal[], slot: string): Day[] {
  return cookedNights(rows.filter((r) => r.slot === slot)).map((r) => r.day as Day);
}
