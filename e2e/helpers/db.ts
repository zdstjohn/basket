import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/db/types";
import { getOrCreateWeek } from "../../lib/db/queries/weeks";
import { tacos } from "../../lib/fixtures/tacos";
import { todayIn, weekStartFor, type Day } from "../../lib/domain/weeks";
import { addDays } from "../../lib/week/format";

/** A Supabase client signed in as a test user (the same password the test login route uses). */
export async function clientFor(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const password = process.env.E2E_PASSWORD;
  if (!url || !key || !password) throw new Error("Supabase env and E2E_PASSWORD are needed for DB seeding");
  const sb = createClient<Database>(url, key, { auth: { persistSession: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  return sb;
}

const DAY_IDS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Puts a favorite dinner `daysAgo` days back from today (in the household's time zone) straight in the database,
 * with the test user's own session. The date may fall in this week's row or last week's; the right one is found or made.
 * The meal is found by name, or made with the tacos fixture's ingredients and planned once.
 */
export async function seedPastDinner(
  email: string,
  o: { mealName: string; daysAgo: number; sourceUrl?: string },
): Promise<{ mealId: string; date: string }> {
  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id, week_start, time_zone").single();
  if (hError) throw new Error(hError.message);
  const date = addDays(todayIn(household.time_zone), -o.daysAgo);
  const weekStart = weekStartFor(new Date(`${date}T12:00:00Z`), household.week_start as Day, household.time_zone);

  // The week screen may be making this week's row at the same moment; this finds it either way.
  const week = await getOrCreateWeek(sb, household.id, weekStart);

  let { data: meal } = await sb.from("meals").select("id").eq("household_id", household.id).eq("name", o.mealName).maybeSingle();
  if (!meal) {
    const made = await sb
      .from("meals")
      .insert({
        household_id: household.id,
        name: o.mealName,
        base_servings: tacos.baseServings,
        ingredients: tacos.ingredients as never,
        veg_swap: tacos.vegSwap as never,
        is_favorite: true,
        times_planned: 1,
        source_url: o.sourceUrl ?? null,
      })
      .select("id")
      .single();
    if (made.error) throw new Error(made.error.message);
    meal = made.data;
  }

  const day = DAY_IDS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const { error } = await sb
    .from("week_meals")
    .upsert({ household_id: household.id, week_id: week.id, day, slot: "dinner", meal_id: meal.id }, { onConflict: "week_id,day,slot" });
  if (error) throw new Error(error.message);
  return { mealId: meal.id, date };
}
