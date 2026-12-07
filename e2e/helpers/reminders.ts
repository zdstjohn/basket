import { expect, type APIRequestContext, type BrowserContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/db/types";
import { getOrCreateWeek, setWeekMeal } from "../../lib/db/queries/weeks";
import { prepFor } from "../../lib/db/queries/meals";
import { tacos } from "../../lib/fixtures/tacos";
import type { CookMethod } from "../../lib/domain/types";
import { todayIn, weekStartFor, type Day } from "../../lib/domain/weeks";
import { addDays } from "../../lib/week/format";
import { clientFor } from "./db";

/** The seed-only token function, for the reminders job (a plain publishable-key client; seed-only). */
export async function mintRemindersToken(): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase env is needed to mint a cron token");
  const sb = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("test_cron_token", { job: "reminders" });
  // The code only: a token never goes into a test's output.
  if (error) throw new Error(`test_cron_token failed (${error.code}); is supabase/seed.sql loaded?`);
  if (typeof data !== "string" || !/^[0-9a-f]{64}$/.test(data)) throw new Error("test_cron_token returned no token");
  return data;
}

/** The household's own time zone and its local today, read with the member's session. */
export async function householdToday(email: string): Promise<{ timeZone: string; today: string }> {
  const sb = await clientFor(email);
  const { data, error } = await sb.from("households").select("time_zone").single();
  if (error) throw new Error(error.message);
  return { timeZone: data.time_zone, today: todayIn(data.time_zone) };
}

/**
 * The instant that reads `hhmm` on the day `dayOffset` days from the time zone's real local today, in that zone
 * (not the runner's UTC), whichever side of a clock change it falls.
 */
export function localAt(timeZone: string, dayOffset: number, hhmm: string): string {
  const date = addDays(todayIn(timeZone), dayOffset);
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  for (let offset = -14; offset <= 14; offset++) {
    const at = new Date(Date.UTC(y, m - 1, d, h + offset, min));
    const parts = Object.fromEntries(fmt.formatToParts(at).map((p) => [p.type, p.value]));
    if (`${parts.year}-${parts.month}-${parts.day}` === date && Number(parts.hour) === h && Number(parts.minute) === min) {
      return at.toISOString();
    }
  }
  throw new Error(`No ${hhmm} on ${date} in ${timeZone}`);
}

const DAY_IDS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Makes a meal and plans it as dinner on that date (YYYY-MM-DD) in the right week row, with the member's own session.
 * Its prep is worked out the way the app does it, so the cron route finds it without the week screen having loaded.
 */
export async function seedDinnerOn(
  email: string,
  date: string,
  meal: { name: string; steps?: string[]; method?: CookMethod },
): Promise<{ mealId: string; weekMealId: string; date: string }> {
  const sb = await clientFor(email);
  const { data: household, error: hError } = await sb.from("households").select("id, week_start, time_zone").single();
  if (hError) throw new Error(hError.message);
  const weekStart = weekStartFor(new Date(`${date}T12:00:00Z`), household.week_start as Day, household.time_zone);
  const week = await getOrCreateWeek(sb, household.id, weekStart);

  const ingredients = tacos.ingredients as never;
  const prep = prepFor({
    name: meal.name,
    steps: meal.steps ?? null,
    ingredients,
    method: meal.method ?? null,
    total_minutes: null,
  });
  const made = await sb
    .from("meals")
    .insert({
      household_id: household.id,
      name: meal.name,
      base_servings: tacos.baseServings,
      ingredients,
      is_favorite: false,
      method: meal.method ?? null,
      steps: meal.steps ?? null,
      prep: prep as never,
    })
    .select("id")
    .single();
  if (made.error) throw new Error(made.error.message);

  const day = DAY_IDS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  await setWeekMeal(sb, week.id, day, "dinner", made.data.id);
  const row = await sb.from("week_meals").select("id").eq("week_id", week.id).eq("day", day).eq("slot", "dinner").single();
  if (row.error) throw new Error(row.error.message);
  return { mealId: made.data.id, weekMealId: row.data.id, date };
}

/** POSTs /api/cron/reminders with a fresh token and the route's own clock set to `atIso`. */
export async function runReminders(
  request: APIRequestContext,
  atIso: string,
): Promise<{ sent: number; gone: number; failed: number }> {
  const token = await mintRemindersToken();
  const res = await request.post("/api/cron/reminders", { headers: { authorization: `Bearer ${token}` }, data: { at: atIso } });
  expect(res.status(), "POST /api/cron/reminders").toBe(200);
  return (await res.json()) as { sent: number; gone: number; failed: number };
}

/** What the fake sender was asked to send to this endpoint (payload strings), through the e2e-only route. */
export async function fakeSends(request: APIRequestContext, endpoint: string): Promise<string[]> {
  const res = await request.get(`/api/test/push?endpoint=${encodeURIComponent(endpoint)}`);
  expect(res.status(), "GET /api/test/push").toBe(200);
  const body = (await res.json()) as { sent: { endpoint: string; payload: string }[] };
  return body.sent.map((s) => s.payload);
}

/** A fresh fake push endpoint on an allowed host. */
export const fakeEndpoint = (): string => `https://fcm.googleapis.com/fcm/send/e2e-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Replaces PushManager's subscribe and getSubscription with a fake that hands out this endpoint. The fake keeps its
 * state in localStorage, so a reload keeps the subscription the way a real browser does. Nothing reaches a push service.
 */
export async function stubPush(context: BrowserContext, endpoint: string): Promise<void> {
  await context.addInitScript((ep: string) => {
    if (typeof PushManager === "undefined") return;
    // Headless Chromium reports notifications as denied whatever was granted, so the permission is faked too:
    // "default" until the page asks, "granted" after that (kept across reloads, as a phone keeps it).
    const PERM = "e2e:push-permission";
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => window.localStorage.getItem(PERM) ?? "default" });
    Notification.requestPermission = async () => {
      window.localStorage.setItem(PERM, "granted");
      return "granted";
    };
    const KEY = "e2e:push-endpoint";
    const b64 = (n: number) => "A".repeat(n);
    const make = () => ({
      endpoint: ep,
      expirationTime: null,
      options: { userVisibleOnly: true },
      toJSON: () => ({ endpoint: ep, expirationTime: null, keys: { p256dh: b64(87), auth: b64(22) } }),
      unsubscribe: async () => {
        window.localStorage.removeItem(KEY);
        return true;
      },
    });
    PushManager.prototype.subscribe = async function () {
      window.localStorage.setItem(KEY, ep);
      return make() as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      return window.localStorage.getItem(KEY) === ep ? (make() as unknown as PushSubscription) : null;
    };
  }, endpoint);
}
