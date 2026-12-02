import { expect, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clientFor } from "./helpers/db";
import { createHousehold } from "./helpers/household";
import { mintToken, runBasketCheck, SALE_STORE, useStore } from "./helpers/sales";

// The weekly basket check end to end, on the real chain: the route, the anon client, PostgREST, the definer functions
// of 0023 and the fake Kroger store (KROGER_FAKE=1). Needs supabase/seed.sql (test_cron_token) loaded.
test.use({ serviceWorkers: "block" });

test("the door is locked: no header, a guessed token or a used token gets nothing, and members cannot reach the store tables", async ({ page, request }) => {
  expect((await request.post("/api/cron/basket")).status()).toBe(401);
  const guessed = await request.post("/api/cron/basket", { headers: { authorization: `Bearer ${"0".repeat(64)}` } });
  expect(guessed.status()).toBe(401);
  expect(await guessed.json()).toEqual({ error: "unauthorized" });

  // A token is good once.
  const token = await mintToken();
  const send = () =>
    request.post("/api/cron/basket", { headers: { authorization: `Bearer ${token}` }, data: { only: SALE_STORE.id } });
  const first = await send();
  expect(first.status()).toBe(200);
  expect(await first.json()).toEqual(expect.objectContaining({ stopped: expect.any(String) }));
  const again = await send();
  expect(again.status()).toBe(401);
  expect(await again.text()).not.toContain(token);

  // A signed-in member can read none of it and call none of it.
  const email = await createHousehold(page, "door");
  const sb = await clientFor(email);
  expect((await sb.from("store_basket_prices").select("upc")).error).not.toBeNull();
  const write = await sb.rpc("basket_write", { token: "0".repeat(64), loc: SALE_STORE.id, rows: [], missed: [] });
  expect(write.error).not.toBeNull();
  // The pg_net queue is never reachable through the API (P5).
  const queue = await (sb as unknown as SupabaseClient).schema("net").from("http_request_queue").select("id");
  expect(queue.error).not.toBeNull();
});

test("one real run fills the sale store's week, and store_sales reads it back intact", async ({ page, request }) => {
  const email = await createHousehold(page, "basket");
  await useStore(email, SALE_STORE);

  expect(await runBasketCheck(request)).toEqual({ stopped: "none_due" });

  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id").single();
  if (hError) throw new Error(hError.message);
  const { data, error } = await sb.rpc("store_sales", { h: household.id });
  expect(error).toBeNull();
  const rows = data ?? [];
  // camelCase rows reach jsonb_to_recordset whole: price, sale price and how it is sold all arrive.
  expect(rows).toContainEqual(
    expect.objectContaining({
      food: "chicken thighs",
      upc: "0020000000101",
      regular_cents: 399,
      promo_cents: 299,
      sold_by: "WEIGHT",
      history: [],
    }),
  );
  expect(rows).toContainEqual(expect.objectContaining({ food: "bell peppers", regular_cents: 129, promo_cents: 79 }));
  // Stored under the basket food, never the search term.
  expect(rows.some((r) => r.food === "penne pasta")).toBe(false);
});
