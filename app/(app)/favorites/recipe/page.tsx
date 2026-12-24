import { redirect } from "next/navigation";
import { FamilyRecipeScreen } from "@/components/cards/FamilyRecipeScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import { isDay } from "@/lib/week/format";
import { parsePick } from "@/lib/week/pick";

export const metadata = { title: "Family recipe" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page(props: PageProps<"/favorites/recipe">) {
  const { meal, day, slot, week } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  if (typeof meal !== "string" || !UUID.test(meal)) redirect("/favorites");
  const night = typeof day === "string" && isDay(day) && typeof slot === "string" && household.slots.includes(slot) ? { day, slot, week: parsePick(week) } : null;
  return <FamilyRecipeScreen key={meal} household={household} mealId={meal} night={night} />;
}
