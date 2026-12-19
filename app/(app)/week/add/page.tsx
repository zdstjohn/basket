import { redirect } from "next/navigation";
import { AddMealScreen } from "@/components/add-meal/AddMealScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import type { Day } from "@/lib/domain/weeks";
import { isDay } from "@/lib/week/format";
import { startQuery } from "@/lib/add-meal-saved";

export const metadata = { title: "Add a dinner" };

export default async function Page(props: PageProps<"/week/add">) {
  const { day, slot, q, run } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const slotName = typeof slot === "string" ? slot : "";
  if (typeof day !== "string" || !isDay(day) || !household.slots.includes(slotName)) redirect("/week");
  return <AddMealScreen household={household} day={day as Day} slot={slotName} initialQuery={startQuery(q)} searchNow={run === "1"} />;
}
