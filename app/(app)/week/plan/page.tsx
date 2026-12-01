import { redirect } from "next/navigation";
import { PlanScreen } from "@/components/plan/PlanScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Plan my week" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return <PlanScreen household={household} />;
}
