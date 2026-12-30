"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/db/client";
import type { Household } from "@/lib/db/rows";
import { onHouseholdWrite, writesSoFar } from "@/lib/db/writes";
import { subscribeHousehold } from "@/lib/realtime";

/** Favorites is read once the screen in front has had this long to itself. */
const QUIET_MS = 2000;

/**
 * Keeps the tabs ready on the phone, so a tap never waits for the server. The nav links fetch each tab's page ahead of the
 * tap; a page carries the household and its people, so when either changes, here or on another phone, all of them are
 * fetched again.
 */
export function TabsReady({ household }: { household: Household }) {
  const router = useRouter();
  const path = usePathname();
  const now = useRef(household);
  useEffect(() => {
    now.current = household;
  }, [household]);

  useEffect(() => {
    const sb = createBrowserClient();
    let known: string | null = null;
    const look = async () => {
      const [home, people, members] = await Promise.all([
        sb.from("households").select("*").eq("id", household.id).maybeSingle(),
        sb.from("people").select("*").eq("household_id", household.id).order("id"),
        sb.from("members").select("user_id, role").eq("household_id", household.id).order("user_id"),
      ]);
      if (home.error || people.error || members.error) return; // the next change or foreground looks again
      const is = JSON.stringify([home.data, people.data, members.data]);
      if (known !== null && known !== is) router.refresh();
      known = is;
    };
    const stopWrites = onHouseholdWrite(() => router.refresh());
    const stop = subscribeHousehold(household.id, ["households", "people"], () => void look().catch(() => {}));
    return () => {
      stopWrites();
      stop();
    };
  }, [household.id, router]);

  // Favorites' dinners too, while another tab is open. Checked again now and then: a change on this phone drops them.
  useEffect(() => {
    if (path !== "/week" && path !== "/list" && path !== "/household") return;
    let tried = -1;
    const warm = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false || tried === writesSoFar()) return;
      tried = writesSoFar();
      void import("@/lib/favorites-kept").then((m) => m.warmFavorites(createBrowserClient(), now.current)).catch(() => {});
    };
    const timer = setInterval(warm, QUIET_MS);
    return () => clearInterval(timer);
  }, [path]);
  return null;
}
