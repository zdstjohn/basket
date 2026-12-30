import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { listBasics } from "@/lib/db/queries/basics";
import { listPeople } from "@/lib/db/queries/household";
import { mealPhotoSrcs } from "@/lib/db/queries/meals";
import { getOrCreateWeek, readWeekCount, readWeekPlan } from "@/lib/db/queries/weeks";
import type { MealRow, Week, WeekMeal } from "@/lib/db/rows";
import type { Basic } from "@/lib/domain/basics";
import { cleanDays } from "@/lib/domain/busy";
import type { Side } from "@/lib/domain/sides";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { previousWeekStart } from "@/lib/week/format";

export interface WeekData {
  week: Week;
  weekMeals: WeekMeal[];
  /** The dinners' meals and their sides' meals. */
  meals: Map<string, MealRow>;
  /** What goes beside each dinner (sidesFor). */
  sides: Side[];
  photos: Record<string, string | null>;
  people: Person[];
  /** Dinners planned the week before the one shown (the Repeat button needs at least one). */
  lastWeek: { id: string; count: number } | null;
  /** Busy nights: `every` is the household's list (read fresh), `thisWeek` is this week's own. */
  busy: { every: Day[]; thisWeek: Day[] };
  /** The usual breakfasts and lunchboxes; empty when they could not be read (the card is then simply absent). */
  basics: Basic[];
  /** This week's days with no school. */
  daysOff: Day[];
}

/** Everything a week's page shows, read at once. A brand-new week is made only when it is the one on screen (`make`); otherwise it is null. */
export async function readWeek(sb: SupabaseClient<Database>, householdId: string, weekStart: string, make: boolean): Promise<{ read: WeekData; meals: MealRow[] } | null> {
  // Everything is read at once (Dec 18 speed pass: this was five trips one after another). The week comes with
  // its dinners and their meals in one read; only a brand-new week needs a second trip, to create it.
  const basicsRead = listBasics(sb, householdId).catch((): Basic[] => []); // caught on its own: never blanks the week
  const [people, plan, prev, hh] = await Promise.all([
    listPeople(sb, householdId),
    readWeekPlan(sb, householdId, weekStart),
    readWeekCount(sb, householdId, previousWeekStart(weekStart)),
    // The household prop is as old as the page, so the list is read here.
    sb.from("households").select("busy_days").eq("id", householdId).single(),
  ]);
  if (hh.error) throw new Error(hh.error.message);
  if (!plan && !make) return null;
  const { week, weekMeals, meals, sides } = plan ?? { week: await getOrCreateWeek(sb, householdId, weekStart), weekMeals: [], meals: [], sides: [] };
  const [basics, photos] = await Promise.all([basicsRead, mealPhotoSrcs(sb, meals)]);
  return {
    meals,
    read: {
      week,
      weekMeals,
      meals: new Map(meals.map((m) => [m.id, m])),
      sides,
      photos,
      people,
      lastWeek: prev,
      busy: { every: cleanDays(hh.data?.busy_days), thisWeek: cleanDays(week.busy_days) },
      basics,
      daysOff: cleanDays(week.days_off),
    },
  };
}
