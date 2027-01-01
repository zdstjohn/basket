import { redirect } from "next/navigation";

/** Sales are a part of Add a dinner now; an old link still opens the week. */
export default function Page() {
  redirect("/week");
}
