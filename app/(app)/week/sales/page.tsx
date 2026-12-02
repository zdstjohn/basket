import { redirect } from "next/navigation";
import { SalesScreen } from "@/components/sales/SalesScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "On sale this week" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return <SalesScreen household={household} />;
}
