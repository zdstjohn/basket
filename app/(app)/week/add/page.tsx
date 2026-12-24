import { redirect } from "next/navigation";
import { AddMealScreen } from "@/components/add-meal/AddMealScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import type { Day } from "@/lib/domain/weeks";
import { isDay } from "@/lib/week/format";
import { parsePick, withWeek } from "@/lib/week/pick";
import { startQuery } from "@/lib/add-meal-saved";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata = { title: "Add a dinner" };

export default async function Page(props: PageProps<"/week/add">) {
  const { day, slot, q, run, week, side } = await props.searchParams;
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  const slotName = typeof slot === "string" ? slot : "";
  if (typeof day !== "string" || !isDay(day) || !household.slots.includes(slotName)) redirect(withWeek("/week", parsePick(week)));
  return (
    <WeekScope household={household}>
      <AddMealScreen household={household} day={day as Day} slot={slotName} initialQuery={startQuery(q)} searchNow={run === "1"} sideOf={typeof side === "string" && UUID.test(side) ? side : null} />
    </WeekScope>
  );
}
