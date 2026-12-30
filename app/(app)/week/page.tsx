import { redirect } from "next/navigation";
import { WeekScreen } from "@/components/WeekScreen";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import { createServerClient } from "@/lib/db/server";
import { readFirst } from "@/lib/first-server";
import { parsePick, weekStartOf } from "@/lib/week/pick";
import { readWeek } from "@/lib/week/read";

export const metadata = { title: "Week" };

export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const [household, params] = await Promise.all([getMyHouseholdOnce(), searchParams]);
  if (!household) redirect("/onboarding");
  const first = await readFirst(async () => {
    // Never makes a week: opening a page only reads. A brand-new one is made by the screen, as before.
    const got = await readWeek(await createServerClient(), household.id, weekStartOf(parsePick(params.week), household), false);
    return got?.read ?? null;
  });
  return (
    <WeekScope household={household}>
      <WeekScreen household={household} first={first} />
    </WeekScope>
  );
}
