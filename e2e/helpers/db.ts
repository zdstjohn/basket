import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/db/types";
import { getOrCreateWeek, setWeekMeal } from "../../lib/db/queries/weeks";
import { prepFor } from "../../lib/db/queries/meals";
import { tacos } from "../../lib/fixtures/tacos";
import { PLAN_FACTS } from "../../lib/fixtures/plan";
import type { CookMethod, Meal } from "../../lib/domain/types";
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
 * The favorite is found by name, or made with the tacos fixture's ingredients and planned once. With `favorite: false`
 * it is a one-off meal instead, found by name among non-favorites or made with no ingredients. A found meal must
 * have the link asked for (none when none is given), so a test never quietly seeds a different recipe.
 */
export async function seedPastDinner(
  email: string,
  o: { mealName: string; daysAgo: number; sourceUrl?: string; photoUrl?: string; favorite?: boolean },
): Promise<{ mealId: string; date: string }> {
  const favorite = o.favorite ?? true;
  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id, week_start, time_zone").single();
  if (hError) throw new Error(hError.message);
  const date = addDays(todayIn(household.time_zone), -o.daysAgo);
  const weekStart = weekStartFor(new Date(`${date}T12:00:00Z`), household.week_start as Day, household.time_zone);

  // The week screen may be making this week's row at the same moment; this finds it either way.
  const week = await getOrCreateWeek(sb, household.id, weekStart);

  const found = await sb
    .from("meals")
    .select("id, source_url")
    .eq("household_id", household.id)
    .eq("is_favorite", favorite)
    .eq("name", o.mealName)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  let meal: { id: string } | null = found.data;
  if (found.data && found.data.source_url !== (o.sourceUrl ?? null)) {
    throw new Error(`"${o.mealName}" is already saved with the link ${found.data.source_url ?? "(none)"}, not ${o.sourceUrl ?? "(none)"}`);
  }
  if (!meal) {
    const made = await sb
      .from("meals")
      .insert({
        household_id: household.id,
        name: o.mealName,
        base_servings: tacos.baseServings,
        // A one-off dinner (favorite: false) is saved with no ingredients, as a meal only eaten once can be.
        ...(favorite ? { ingredients: tacos.ingredients as never, veg_swap: tacos.vegSwap as never, times_planned: 1 } : {}),
        // Prep is stored as the app stores it, so the week screen has no backfill to write (and no realtime reload to cause).
        prep: prepFor({ name: o.mealName, steps: null, ingredients: favorite ? (tacos.ingredients as never) : null, method: null, total_minutes: null }) as never,
        is_favorite: favorite,
        source_url: o.sourceUrl ?? null,
        photo_url: o.photoUrl ?? null,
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

/**
 * Saves these meals as favorites for the test user's household (the user's own session), with facts. Returns ids by name.
 * Time and method come from `PLAN_FACTS` unless given; `steps` and `sourceUrl` are left unset unless given. The facts are marked checked, so the week never tries to read
 * a page for them. Prep is stored with `prepFor`, as the app stores it, so no backfill write follows; `prep: null` leaves it unset
 * on purpose (one test does, to cover the backfill).
 */
export async function seedFavorites(
  email: string,
  meals: { meal: Meal; minutes?: number | null; method?: CookMethod | null; regular?: boolean; steps?: string[] | null; sourceUrl?: string | null; prep?: null }[],
): Promise<Record<string, string>> {
  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id").single();
  if (hError) throw new Error(hError.message);
  const { data, error } = await sb
    .from("meals")
    .insert(
      meals.map(({ meal, minutes, method, regular, steps, sourceUrl, prep }) => {
        const totalMinutes = minutes === undefined ? (PLAN_FACTS[meal.id]?.minutes ?? null) : minutes;
        const cookMethod = method === undefined ? (PLAN_FACTS[meal.id]?.method ?? null) : method;
        return {
        household_id: household.id,
        name: meal.name,
        base_servings: meal.baseServings,
        ingredients: meal.ingredients as never,
        veg_swap: (meal.vegSwap ?? null) as never,
        everyone_vegetarian: meal.everyoneVegetarian,
        is_favorite: true,
        is_regular: regular ?? false,
        total_minutes: totalMinutes,
        method: cookMethod,
        facts_checked_at: new Date().toISOString(),
        // Written only when given, so a meal seeded without them is the same row as before.
        ...(steps !== undefined ? { steps } : {}),
        ...(sourceUrl !== undefined ? { source_url: sourceUrl } : {}),
        prep: prep === null ? null : (prepFor({ name: meal.name, steps: steps ?? null, ingredients: meal.ingredients as never, method: cookMethod, total_minutes: totalMinutes }) as never),
        };
      }),
    )
    .select("id, name");
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.name, r.id]));
}

/**
 * Plans this meal as dinner on that day of this week, straight in the database with the test user's own session.
 * `servingsOverride` is the night's own servings (a doubled night), or null for the usual amount.
 */
export async function planMeal(email: string, mealId: string, day: Day, servingsOverride: number | null = null): Promise<void> {
  const sb = await clientFor(email);
  const { data: household, error } = await sb.from("households").select("id, week_start, time_zone").single();
  if (error) throw new Error(error.message);
  const week = await getOrCreateWeek(sb, household.id, weekStartFor(new Date(), household.week_start as Day, household.time_zone));
  await setWeekMeal(sb, week.id, day, "dinner", mealId, servingsOverride);
}
