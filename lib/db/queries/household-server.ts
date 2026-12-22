import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/db/server";
import { getMyHome } from "@/lib/db/queries/household";
import type { Household } from "@/lib/db/rows";

/** Postgres "insufficient_privilege": the households table refuses a request with no signed-in user. */
const SIGNED_OUT = "42501";

/**
 * The signed-in person's household and its number of people, read once per request: the layout and the page both ask
 * for it, and the second ask reuses the first answer instead of making another round trip.
 * The layout and the page render side by side, so a signed-out request reaches this read before the layout's own
 * sign-in check sends it away; that refusal goes to sign-in too instead of being logged as a server error.
 */
export const getMyHomeOnce = cache(async () => {
  try {
    return await getMyHome(await createServerClient());
  } catch (e) {
    if ((e as { code?: unknown }).code === SIGNED_OUT) redirect("/login");
    throw e;
  }
});

/** Just the household, from the same one read. */
export async function getMyHouseholdOnce(): Promise<Household | null> {
  return (await getMyHomeOnce())?.household ?? null;
}
