import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { listPeople } from "@/lib/db/queries/household";
import { listFavorites, mealPhotoSrcs } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Dinner, Verdict } from "@/lib/domain/verdicts";
import type { Person } from "@/lib/domain/types";

/** How dinners went, and when each was last had. */
export interface History {
  verdicts: Verdict[];
  dinners: Dinner[];
}

/** What Favorites shows; `history` is null when it could not be read. */
export interface Favorites {
  rows: MealRow[];
  people: Person[];
  photos: Record<string, string | null>;
  history: History | null;
}

/** The household's first slot is its dinner, as on the week's card. */
export async function readHistory(sb: SupabaseClient<Database>, household: Household): Promise<History> {
  const [verdicts, dinners] = await Promise.all([
    listVerdicts(sb, household.id),
    listDinnerDates(sb, household.id, { slot: household.slots?.[0] ?? "dinner" }),
  ]);
  return { verdicts, dinners };
}

/** The saved meals with their photos. People come with the rows, so a row is never drawn without its flags. */
export async function readMeals(sb: SupabaseClient<Database>, householdId: string): Promise<Omit<Favorites, "history">> {
  const [rows, people] = await Promise.all([listFavorites(sb, householdId), listPeople(sb, householdId)]);
  return { rows, people, photos: await mealPhotoSrcs(sb, rows) };
}
