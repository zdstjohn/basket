import { redirect } from "next/navigation";
import { AddMealScreen } from "@/components/add-meal/AddMealScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import type { Day } from "@/lib/domain/weeks";
import { isDay } from "@/lib/week/format";
import { parsePick, withWeek } from "@/lib/week/pick";
import { startQuery } from "@/lib/add-meal-saved";

export const metadata = { title: "Add a dinner" };

export default async function Page(props: PageProps<"/week/add">) {
  const { day, slot, q, run, week } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const slotName = typeof slot === "string" ? slot : "";
  if (typeof day !== "string" || !isDay(day) || !household.slots.includes(slotName)) redirect(withWeek("/week", parsePick(week)));
  return (
    <WeekScope household={household}>
      <AddMealScreen household={household} day={day as Day} slot={slotName} initialQuery={startQuery(q)} searchNow={run === "1"} />
    </WeekScope>
  );
}
