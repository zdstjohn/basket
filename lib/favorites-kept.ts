import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { writesSoFar } from "@/lib/db/writes";
import { readHistory, readMeals, type Favorites } from "@/lib/favorites-read";
import { kept } from "@/lib/kept";
import type { Household } from "@/lib/db/rows";

/** What Favorites last showed, or what was read for it ahead of the tap. */
export const keptFavorites = kept<Favorites>();

/** Reads Favorites while another tab is open, so it opens on its dinners. Does nothing when they are already here. */
export async function warmFavorites(sb: SupabaseClient<Database>, household: Household): Promise<void> {
  if (keptFavorites.get(household.id)) return;
  const before = writesSoFar();
  const [meals, history] = await Promise.all([readMeals(sb, household.id), readHistory(sb, household).catch(() => null)]);
  if (!keptFavorites.get(household.id)) keptFavorites.set(household.id, { ...meals, history }, before);
}
