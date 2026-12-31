import { redirect } from "next/navigation";
import { parsePick, withWeek } from "@/lib/week/pick";

/** Use it up is the planner's second question now; an old link opens it there. */
export default async function Page(props: PageProps<"/week/use-up">) {
  const { week } = await props.searchParams;
  redirect(withWeek("/week/plan?step=foods", parsePick(week)));
}
