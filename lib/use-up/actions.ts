// The Use it up screen's three actions. Each one says what to show; none writes before it is asked to.
import type { SupabaseClient } from '@supabase/supabase-js';
import { addUseUp, removeUseUp } from '@/lib/db/queries/use-up';
import type { MealRow, WeekMeal } from '@/lib/db/rows';
import type { Database } from '@/lib/db/types';
import type { Flag } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';
import { todayIn, type Day } from '@/lib/domain/weeks';
import { addToNextNight, nextOpen } from './add';
import { checkAdd } from './match';
import { noOpenLine, outcomeLine, USE_UP_COPY } from './words';

type Sb = SupabaseClient<Database>;

/** Add: a repeat or a full list is said without asking the server; the chip shows once the insert answers. */
export async function addFood(
  sb: Sb,
  o: { householdId: string; weekId: string; foods: string[]; typed: string; offline: boolean },
): Promise<{ say: string | null; foods: string[] }> {
  const check = checkAdd(o.foods, o.typed);
  if (check === null) return { say: null, foods: o.foods };
  if ('say' in check) return { say: check.say, foods: o.foods };
  if (o.offline) return { say: USE_UP_COPY.offline, foods: o.foods };
  let r: Awaited<ReturnType<typeof addUseUp>>;
  try {
    r = await addUseUp(sb, { householdId: o.householdId, weekId: o.weekId, food: check.food });
  } catch {
    return { say: USE_UP_COPY.failed, foods: o.foods };
  }
  if (r === 'there') return { say: USE_UP_COPY.repeat, foods: o.foods };
  if (r === 'full') return { say: USE_UP_COPY.full, foods: o.foods };
  return { say: null, foods: [...o.foods, check.food] };
}

/** ×: works at any count, 12 included. */
export async function removeFood(
  sb: Sb,
  o: { weekId: string; foods: string[]; food: string; offline: boolean },
): Promise<{ say: string | null; foods: string[] }> {
  if (o.offline) return { say: USE_UP_COPY.offline, foods: o.foods };
  try {
    await removeUseUp(sb, o.weekId, [o.food]);
  } catch {
    return { say: USE_UP_COPY.failed, foods: o.foods };
  }
  return { say: null, foods: o.foods.filter((f) => f !== o.food) };
}

export type PlanShow = { say: string } | { warn: { name: string; flags: Flag[]; people: Person[]; key: string } };

/**
 * "+" and "Add anyway": the night is chosen now, at the tap, so a screen left open past midnight never writes last night.
 * "Add anyway" calls this again with `acknowledged` = the warning's key, and the night is chosen again.
 */
export async function planDinner(
  sb: Sb,
  o: {
    householdId: string; week: { id: string; week_start: string }; weekMeals: WeekMeal[]; days: Day[]; slot: string;
    timeZone: string; row: MealRow; offline: boolean; acknowledged?: string; now?: Date;
  },
): Promise<PlanShow> {
  if (o.offline) return { say: USE_UP_COPY.offline };
  const today = todayIn(o.timeZone, o.now ?? new Date());
  const day = nextOpen({ days: o.days, weekStart: o.week.week_start, today, weekMeals: o.weekMeals, slot: o.slot });
  if (day === null) {
    const taken = new Set(o.weekMeals.filter((r) => r.slot === o.slot).map((r) => r.day));
    return { say: noOpenLine(o.days.every((d) => taken.has(d))) };
  }
  try {
    const r = await addToNextNight(sb, {
      householdId: o.householdId, weekId: o.week.id, weekStart: o.week.week_start, today, slot: o.slot, day, mealId: o.row.id,
      acknowledged: o.acknowledged,
    });
    if (r.outcome === 'warn') return { warn: { name: o.row.name, flags: r.flags, people: r.people, key: r.key } };
    return { say: outcomeLine(r.outcome, o.row.name, day) };
  } catch {
    return { say: USE_UP_COPY.failed };
  }
}
