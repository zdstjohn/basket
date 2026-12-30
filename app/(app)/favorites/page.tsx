import { redirect } from "next/navigation";
import { FavoritesScreen } from "@/components/FavoritesScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import { createServerClient } from "@/lib/db/server";
import { readHistory, readMeals } from "@/lib/favorites-read";
import { readFirst } from "@/lib/first-server";

export const metadata = { title: "Favorites" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const first = await readFirst(async () => {
    const sb = await createServerClient();
    const [meals, history] = await Promise.all([readMeals(sb, household.id), readHistory(sb, household).catch(() => null)]);
    return { ...meals, history };
  });
  return <FavoritesScreen household={household} first={first} />;
}
