import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GroceriesScreen } from "@/components/household/GroceriesScreen";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata: Metadata = { title: "Groceries" };

export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return <GroceriesScreen household={household} />;
}
