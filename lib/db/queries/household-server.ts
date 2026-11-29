import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/db/server";
import { getMyHousehold } from "@/lib/db/queries/household";

/** Postgres "insufficient_privilege": the households table refuses a request with no signed-in user. */
const SIGNED_OUT = "42501";

/**
 * The signed-in person's household, read once per request: the layout and the page both ask for it, and the
 * second ask reuses the first answer instead of making another round trip. (getUser is deliberately not cached.)
 * The layout and the page render side by side, so a signed-out request reaches this read before the layout's own
 * sign-in check sends it away; that refusal goes to sign-in too instead of being logged as a server error.
 */
export const getMyHouseholdOnce = cache(async () => {
  try {
    return await getMyHousehold(await createServerClient());
  } catch (e) {
    if ((e as { code?: unknown }).code === SIGNED_OUT) redirect("/login");
    throw e;
  }
});
