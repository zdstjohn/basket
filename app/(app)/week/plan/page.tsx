import { redirect } from "next/navigation";
import { PlanFlow } from "@/components/plan/PlanFlow";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Plan my week" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return (
    <WeekScope household={household}>
      <PlanFlow household={household} />
    </WeekScope>
  );
}
