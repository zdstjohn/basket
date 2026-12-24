import { redirect } from "next/navigation";
import { WeekScreen } from "@/components/WeekScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Week" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return (
    <WeekScope household={household}>
      <WeekScreen household={household} />
    </WeekScope>
  );
}
