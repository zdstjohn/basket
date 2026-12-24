import { redirect } from "next/navigation";
import { UseUpScreen } from "@/components/use-up/UseUpScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Use it up" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return (
    <WeekScope household={household}>
      <UseUpScreen household={household} />
    </WeekScope>
  );
}
