import { redirect } from "next/navigation";
import { PhotographScreen } from "@/components/cards/PhotographScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import { isDay } from "@/lib/week/format";
import { parsePick } from "@/lib/week/pick";

export const metadata = { title: "Photograph a recipe" };

export default async function Page(props: PageProps<"/favorites/photograph">) {
  const { day, slot, week } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const pick = parsePick(week);
  // Only a real night of this household is carried on; anything else is a visit from Favorites.
  const next = typeof day === "string" && isDay(day) && typeof slot === "string" && household.slots.includes(slot) ? new URLSearchParams({ day, slot, ...(pick ? { week: pick } : {}) }).toString() : null;
  return <PhotographScreen household={household} next={next} />;
}
