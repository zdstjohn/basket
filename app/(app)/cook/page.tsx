import { redirect } from "next/navigation";
import { CookRoute } from "@/components/cook/CookRoute";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";

export const metadata = { title: "Cook" };

// Never reads searchParams: the recipe is named by the address, which CookRoute reads in the browser, so this page is
// the same for every recipe and the phone can keep it. It hands over only the household's id and time zone.
export default async function Page() {
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  return <CookRoute household={{ id: household.id, time_zone: household.time_zone }} />;
}
