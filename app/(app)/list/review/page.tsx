import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ReviewScreen } from "@/components/ReviewScreen";
import { currentUserId } from "@/lib/db/auth";
import { createServerClient } from "@/lib/db/server";
import { WeekScope } from "@/components/week/WeekScope";
import { getMyHouseholdOnce } from "@/lib/db/queries/household-server";
import { krogerStore } from "@/lib/kroger/banner";
import { cartChains } from "@/lib/kroger/cart-chains";
import { linkStatus } from "@/lib/kroger/link";
import { isCartConfigured } from "@/lib/kroger/oauth";
import { parsePick, withWeek } from "@/lib/week/pick";

export const metadata: Metadata = { title: "Review your cart" };

export default async function Page({ searchParams }: { searchParams: Promise<{ fm?: string | string[]; week?: string | string[] }> }) {
  const { fm, week } = await searchParams;
  const list = withWeek("/list", parsePick(week));
  const sb = await createServerClient();
  const userId = await currentUserId(sb);
  const user = userId ? { id: userId } : null;
  if (!user) redirect("/login");
  const household = await getMyHouseholdOnce();
  if (!household) redirect("/onboarding");
  if (!household.kroger_location_id) redirect(list);
  // A store Basket cannot send a cart to has no review screen: the list says so instead.
  if (!krogerStore(household.kroger_location_name, cartChains()).canSendCart) redirect(list);

  const cartEnabled = isCartConfigured();
  let link: { connected: boolean; profileId: string | null } = { connected: false, profileId: null };
  try {
    link = await linkStatus(sb, user.id);
  } catch {
    // Not knowing is shown as not connected: the family can connect again, and nothing is sent either way.
  }
  const notice = typeof fm === "string" && ["connected", "denied", "failed"].includes(fm) ? (fm as "connected" | "denied" | "failed") : null;

  return (
    <WeekScope household={household}>
      <ReviewScreen
        household={household}
        userId={user.id}
        profileId={link.profileId}
        connected={link.connected}
        cartEnabled={cartEnabled}
        notice={notice}
      />
    </WeekScope>
  );
}
