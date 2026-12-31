import { redirect } from "next/navigation";
import { AddMealScreen } from "@/components/add-meal/AddMealScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Add a recipe" };

/** A recipe for Recipes, with no night picked yet. */
export default async function Page(props: PageProps<"/favorites/add">) {
  const { way } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const open = way === "paste" || way === "type" ? way : "search";
  return (
    <WeekScope household={household}>
      <AddMealScreen key={open} household={household} day={null} slot={household.slots[0] ?? "dinner"} way={open} />
    </WeekScope>
  );
}
