import { expect, type APIRequestContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/db/types";
import { clientFor } from "./db";

/** The fake store with sales of its own (lib/kroger/fake.ts FAKE_SALE_STORE). */
export const SALE_STORE = { id: "70100112", name: "Fred Meyer - Tacoma-Sprague" };

/** The routes that cost money or Kroger lookups: a screen that only reads the sales must call none of them. */
export const PAID: string[] = [
  "/api/recipes/search",
  "/api/estimates",
  "/api/kroger/match",
  "/api/meals/draft",
  "/api/plan/new-recipes",
];

/** rpc test_cron_token through a plain publishable-key client (seed-only function). */
export async function mintToken(): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase env is needed to mint a cron token");
  const sb = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("test_cron_token", { job: "basket" });
  // The code only: a token never goes into a test's output.
  if (error) throw new Error(`test_cron_token failed (${error.code}); is supabase/seed.sql loaded?`);
  if (typeof data !== "string" || !/^[0-9a-f]{64}$/.test(data)) throw new Error("test_cron_token returned no token");
  return data;
}

/** Sets the household's store through the member's own session (column grant from 0004). */
export async function useStore(email: string, store: { id: string; name: string }): Promise<void> {
  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id").single();
  if (hError) throw new Error(hError.message);
  const { error } = await sb
    .from("households")
    .update({ kroger_location_id: store.id, kroger_location_name: store.name })
    .eq("id", household.id);
  if (error) throw new Error(error.message);
}

/** POST /api/cron/basket for the sale store with a fresh token each call, until stopped === 'none_due' (at most 6 calls). */
export async function runBasketCheck(request: APIRequestContext): Promise<{ stopped: string }> {
  let stopped = "";
  for (let i = 0; i < 6; i++) {
    const token = await mintToken();
    const res = await request.post("/api/cron/basket", {
      headers: { authorization: `Bearer ${token}` },
      data: { only: SALE_STORE.id },
    });
    expect(res.status(), "POST /api/cron/basket").toBe(200);
    ({ stopped } = (await res.json()) as { stopped: string });
    if (stopped === "none_due") return { stopped };
    expect(stopped, "the basket check stopped early").toBe("done");
  }
  return { stopped };
}
