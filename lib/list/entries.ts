import type { MealRow, WeekMeal } from '@/lib/db/rows';
import { toMeal } from '@/lib/db/queries/meals';
import { cookedNights } from '@/lib/domain/leftovers';
import { sidesFor, type Side } from '@/lib/domain/sides';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';

/**
 * The one place week rows become things to buy. A leftovers night buys nothing (cookedNights),
 * and a night whose meal did not load is left out too. A night's sides follow its dinner, at the household's usual amount
 * (cooking double doubles the dinner, not what goes beside it).
 */
export function weekEntries(
  rows: WeekMeal[],
  meals: Map<string, MealRow>,
  slots?: readonly string[],
  sides: Side[] = [],
): { meal: Meal; servings: number | null }[] {
  // A slot that is off buys nothing: rows in it are dropped before leftovers are worked out.
  const on = slots ? rows.filter((r) => slots.includes(r.slot)) : rows;
  return cookedNights(on).flatMap((r) => {
    const row = meals.get(r.meal_id);
    const dinner = row ? [{ meal: toMeal(row), servings: r.servings_override === null ? null : Number(r.servings_override) }] : [];
    const beside = sidesFor(sides, r).flatMap((s) => {
      const side = meals.get(s.mealId);
      return side ? [{ meal: toMeal(side), servings: null }] : [];
    });
    return [...dinner, ...beside];
  });
}

/** The days that have a cooked (not leftovers) row in this slot. */
export function plannedDays(rows: WeekMeal[], slot: string): Day[] {
  return cookedNights(rows.filter((r) => r.slot === slot)).map((r) => r.day as Day);
}
