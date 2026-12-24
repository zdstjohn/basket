import { expect, test, type Locator, type Page } from "@playwright/test";
import { openHousehold, unfold } from "./helpers/open-household";
import { createHousehold, joinAsPartner } from "./helpers/household";
import { signInAs } from "./helpers/auth";
import { setLook } from "./helpers/look";
import { noonLosAngeles } from "./helpers/clock";
import {
  fakeEndpoint,
  fakeSends,
  householdToday,
  localAt,
  mintRemindersToken,
  runReminders,
  seedDinnerOn,
  stubPush,
} from "./helpers/reminders";
import { clientFor } from "./helpers/db";
import { addDays, dayName } from "../lib/week/format";
import type { Day } from "../lib/domain/weeks";

// Reminders, end to end on fakes: PUSH_FAKE=1 records what would be sent and nothing reaches a push service.
// The app's own clock is the real one; the cron route's clock is moved with `at` (which must fall on the household's
// real local today or tomorrow), and the page's clock is only pinned where a card needs "before dinner".

const DAYS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const dayOf = (ymd: string): Day => DAYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
const weekdayOf = (ymd: string): string => dayName(dayOf(ymd));

test.beforeEach(async ({}, info) => {
  // android-small runs only the 360 px check.
  test.skip(info.project.name === "android-small" && !info.title.includes("360 px"), "360 px check only");
});

const reminders = (page: Page): Locator => page.getByRole("region", { name: "Reminders" });
const card = (page: Page): Locator => page.getByRole("region", { name: "To do ahead" });
const SLOW = "Start the slow cooker";

/** Waits for the next write to the database (a setting saved at once). */
const nextSave = (page: Page) =>
  page.waitForResponse((r) => r.url().includes("/rest/v1/") && ["POST", "PATCH"].includes(r.request().method()));

async function choose(page: Page, select: Locator, label: string): Promise<void> {
  const saved = nextSave(page);
  await select.selectOption({ label });
  await saved;
}

/** Turns reminders on for this phone on the Household screen and waits for the test message. */
async function turnOnHere(page: Page): Promise<void> {
  await openHousehold(page);
  await reminders(page).getByRole("button", { name: "Turn on reminders on this phone" }).click();
  await expect(reminders(page).getByText("On for this phone")).toBeVisible();
}

test("prep is found, shown and editable on the dinner's sheet", async ({ page }) => {
  const email = await createHousehold(page, "prep-sheet");
  const { today } = await householdToday(email);
  const day = dayOf(today);

  await page.goto(`/week/add?day=${day}&slot=dinner`);
  await page.getByRole("button", { name: "Paste a recipe" }).click();
  await page.getByRole("button", { name: "Type it myself" }).click();
  await page.getByLabel("What’s it called?").fill("Slow cooker chili");
  await page.getByRole("button", { name: "Start" }).click();
  const row = page.getByRole("group", { name: "Ingredient 1" });
  await row.getByLabel("Name").fill("kidney beans");
  await row.getByLabel("Amount").fill("2");
  await row.getByLabel("Unit").fill("can");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: `Add to ${dayName(day)}`, exact: true }).click();
  await expect(page).toHaveURL(/\/week$/);

  const open = async () => {
    await page.getByRole("button", { name: /Slow cooker chili/ }).first().click();
    return page.getByRole("dialog", { name: "Slow cooker chili" });
  };
  let sheet = await open();
  const line = sheet.getByTestId("meal-ahead");
  await expect(line).toContainText("Ahead: start the slow cooker by 10:00 am");

  await line.getByRole("button", { name: "Edit" }).click();
  const ahead = page.getByRole("dialog", { name: "To do ahead" });
  await expect(ahead.getByTestId("ahead-item")).toHaveCount(1);
  await expect(ahead.getByText("With dinner at 6:00 pm, that’s by 10:00 am.")).toBeVisible();
  await ahead.getByRole("button", { name: "+ Add something to do ahead" }).click();
  await ahead.getByLabel("What to do").last().fill("Soak the dried beans");
  await ahead.getByRole("button", { name: "Save", exact: true }).click();
  await expect(ahead).toHaveCount(0);
  await expect(line).toContainText("start the slow cooker by 10:00 am · soak the dried beans the night before");

  // It survives a reload.
  await page.reload();
  sheet = await open();
  await expect(sheet.getByTestId("meal-ahead")).toContainText("start the slow cooker by 10:00 am · soak the dried beans the night before");

  // The slow cooker off: only the soak part shows.
  await sheet.getByTestId("meal-ahead").getByRole("button", { name: "Edit" }).click();
  const again = page.getByRole("dialog", { name: "To do ahead" });
  await again.getByRole("switch", { name: `Remind us: ${SLOW}` }).click();
  await again.getByRole("button", { name: "Save", exact: true }).click();
  await expect(again).toHaveCount(0);
  const text = (await sheet.getByTestId("meal-ahead").textContent()) ?? "";
  expect(text).toContain("soak the dried beans the night before");
  expect(text).not.toContain("slow cooker");
});

test("the card shows tomorrow's prep, and Done follows to the other phone", async ({ page, browser }) => {
  const email = await createHousehold(page, "prep-card");
  const { today } = await householdToday(email);
  const tomorrow = addDays(today, 1);
  await seedDinnerOn(email, tomorrow, { name: "Slow cooker chili" });
  const { context, page: partner } = await joinAsPartner(page, browser);
  try {
    await page.goto("/week");
    await partner.goto("/week");
    for (const p of [page, partner]) {
      const c = card(p);
      await expect(c).toBeVisible();
      await expect(c).toContainText("Tomorrow by 10:00 am");
      await expect(c).toContainText(SLOW);
      await expect(c).toContainText(`For ${weekdayOf(tomorrow)}’s Slow cooker chili`);
    }

    await page.getByRole("button", { name: `Done: ${SLOW}` }).click();
    await expect(card(page).getByText("Done", { exact: true })).toBeVisible();
    await expect(card(page).getByRole("button", { name: `Undo: ${SLOW}` })).toBeVisible();
    await expect(card(partner)).toHaveCount(0, { timeout: 5000 });

    await card(page).getByRole("button", { name: `Undo: ${SLOW}` }).click();
    await expect(card(page).getByRole("button", { name: `Done: ${SLOW}` })).toBeVisible();
    await expect(card(partner).getByRole("button", { name: `Done: ${SLOW}` })).toBeVisible({ timeout: 5000 });

    await page.getByRole("button", { name: `Done: ${SLOW}` }).click();
    await expect(card(page).getByText("Done", { exact: true })).toBeVisible();
    await expect(card(page)).toHaveCount(0, { timeout: 12_000 });
    await expect(card(partner)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("no card when nothing is due", async ({ page }) => {
  const email = await createHousehold(page, "prep-none");
  const { today } = await householdToday(email);
  await seedDinnerOn(email, today, { name: "Chicken tacos" });
  await page.goto("/week");
  await expect(page.getByRole("button", { name: /Chicken tacos/ }).first()).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test.describe("on a phone with push", () => {
  // These runs of the cron route count what it sent across the whole database, so they take turns.
  test.describe.configure({ mode: "serial" });
  test.skip(({ browserName }) => browserName !== "chromium", "push runs on the Pixel");

  test("turning on, the test, the evening run, and Done stops the timed one", async ({ page, context, request }) => {
    const endpoint = fakeEndpoint();
    await context.grantPermissions(["notifications"]);
    await stubPush(context, endpoint);
    const email = await createHousehold(page, "push-on");
    const { timeZone, today } = await householdToday(email);

    await openHousehold(page);
    const section = reminders(page);
    await expect(section.getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
    expect(await fakeSends(request, endpoint)).toHaveLength(0);
    await turnOnHere(page);
    await expect.poll(async () => (await fakeSends(request, endpoint)).length).toBe(1);
    const [first] = await fakeSends(request, endpoint);
    expect(first).toContain('"web_push":8030');
    expect(first).toContain("Reminders are on");

    // The evening time is kept.
    await choose(page, section.getByLabel("At", { exact: true }), "8:15 pm");
    await page.reload();
    await unfold(page);
    await expect(section.getByLabel("At", { exact: true })).toHaveValue("20:15");
    await expect(section.getByLabel("At", { exact: true }).locator("option:checked")).toHaveText("8:15 pm");

    // Timed reminders start on; then tomorrow's dinner: the evening summary goes once.
    await expect(section.getByRole("switch", { name: "Timed reminders" })).toBeChecked();
    await seedDinnerOn(email, addDays(today, 1), { name: "Slow cooker chili" });
    const evening = localAt(timeZone, 0, "20:15");
    expect((await runReminders(request, evening)).sent).toBe(1);
    const sends = await fakeSends(request, endpoint);
    expect(sends).toHaveLength(2);
    expect(sends[1]).toContain("Tomorrow: Slow cooker chili");
    expect((await runReminders(request, evening)).sent).toBe(0);

    // A dinner today whose step is done sends no timed reminder.
    await seedDinnerOn(email, today, { name: "Slow cooker stew" });
    await page.clock.setFixedTime(noonLosAngeles(today));
    await page.goto("/week");
    const row = card(page).getByRole("listitem").filter({ hasText: "Slow cooker stew" });
    await expect(row).toBeVisible();
    // The row says Done before the save lands, and the cron route reads the saved one.
    const saved = page.waitForResponse((r) => r.url().includes("/rpc/prep_mark"));
    await row.getByRole("button", { name: `Done: ${SLOW}` }).click();
    await expect(row.getByText("Done", { exact: true })).toBeVisible();
    expect((await saved).ok()).toBe(true);
    expect((await runReminders(request, localAt(timeZone, 0, "09:30"))).sent).toBe(0);

    // Turning off, and it stays off.
    await openHousehold(page);
    await section.getByRole("button", { name: "Turn off on this phone" }).click();
    await expect(section.getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
    await page.reload();
    await unfold(page);
    await expect(section.getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
  });

  test("quiet hours: nothing is sent, and the section says so", async ({ page, context, request }) => {
    const endpoint = fakeEndpoint();
    await context.grantPermissions(["notifications"]);
    await stubPush(context, endpoint);
    const email = await createHousehold(page, "push-quiet");
    const { timeZone, today } = await householdToday(email);
    await turnOnHere(page);
    const section = reminders(page);
    await choose(page, section.getByLabel("Quiet from"), "6:00 pm");
    await choose(page, section.getByLabel("Quiet until"), "11:00 pm");
    await choose(page, section.getByLabel("At", { exact: true }), "8:15 pm");
    await expect(section.getByText("That’s inside your quiet hours, so it won’t be sent.")).toBeVisible();

    await seedDinnerOn(email, addDays(today, 1), { name: "Slow cooker chili" });
    const before = (await fakeSends(request, endpoint)).length;
    expect((await runReminders(request, localAt(timeZone, 0, "20:15"))).sent).toBe(0);
    expect(await fakeSends(request, endpoint)).toHaveLength(before);
  });

  test("the door: no header, a used token and a member are all refused", async ({ page, request }) => {
    expect((await request.post("/api/cron/reminders")).status()).toBe(401);

    const token = await mintRemindersToken();
    const body = { at: localAt("America/Los_Angeles", 0, "12:00") };
    const first = await request.post("/api/cron/reminders", { headers: { authorization: `Bearer ${token}` }, data: body });
    expect(first.status()).toBe(200);
    const again = await request.post("/api/cron/reminders", { headers: { authorization: `Bearer ${token}` }, data: body });
    expect(again.status()).toBe(401);

    const email = await createHousehold(page, "push-door");
    const sb = await clientFor(email);
    const { error } = await sb.rpc("reminders_material", { token: "0".repeat(64) });
    expect(error).not.toBeNull();
  });

  test("signing out unlinks this phone", async ({ page, context }) => {
    const endpoint = fakeEndpoint();
    await context.grantPermissions(["notifications"]);
    await stubPush(context, endpoint);
    const email = await createHousehold(page, "push-signout");
    await turnOnHere(page);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await signInAs(page, email);
    await openHousehold(page);
    await expect(reminders(page).getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
  });
});

test("blocked notifications are explained", async ({ page, context }, info) => {
  test.skip(info.project.name !== "pixel-7", "the Pixel");
  await context.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "denied" });
  });
  await createHousehold(page, "push-blocked");
  await openHousehold(page);
  await expect(reminders(page).getByText("Notifications are blocked for Basket on this phone")).toBeVisible();
});

test("Safari in a tab asks for the Home Screen icon", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone-17", "the iPhone");
  await createHousehold(page, "push-safari");
  await openHousehold(page);
  await expect(reminders(page).getByText("On iPhone, reminders need the Home Screen icon")).toBeVisible();
  await expect(reminders(page).getByRole("button", { name: "Turn on reminders on this phone" })).toHaveCount(0);
});

/** Every tap target in `scope` is at least 44 x 44 (a label around a small native input counts), and nothing scrolls sideways. */
async function sizes(page: Page, scope: Locator, what: string): Promise<void> {
  await expect(scope.first()).toBeVisible();
  const small = await scope.first().evaluate((root) => {
    const out: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>("button, a, select, input")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      let box = el.getBoundingClientRect();
      const label = el instanceof HTMLInputElement ? el.closest("label") : null;
      if (label) {
        const lb = label.getBoundingClientRect();
        if (lb.width * lb.height > box.width * box.height) box = lb;
      }
      if (box.width === 0 && box.height === 0) continue;
      if (box.width < 43.5 || box.height < 43.5) {
        out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
      }
    }
    return out;
  });
  expect(small, `${what}: targets under 44 px`).toEqual([]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${what}: sideways scroll`).toBeLessThanOrEqual(360);
}

test("sizes at 360 px: the card, the Reminders section and the sheet, in both looks", async ({ page, context, browserName }) => {
  test.slow();
  await page.setViewportSize({ width: 360, height: 800 });
  const endpoint = fakeEndpoint();
  await context.grantPermissions(["notifications"]).catch(() => {});
  await stubPush(context, endpoint);
  const email = await createHousehold(page, "push-sizes");
  const { today } = await householdToday(email);

  for (const look of ["light", "dark"] as const) {
    await setLook(page, look);
    await openHousehold(page);
    if (browserName === "chromium") {
      await expect(reminders(page).getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
      await sizes(page, reminders(page), `${look}: reminders off`);
      await reminders(page).getByRole("button", { name: "Turn on reminders on this phone" }).click();
      await expect(reminders(page).getByText("On for this phone")).toBeVisible();
      await sizes(page, reminders(page), `${look}: reminders on`);
      await reminders(page).getByRole("button", { name: "Turn off on this phone" }).click();
      await expect(reminders(page).getByRole("button", { name: "Turn on reminders on this phone" })).toBeVisible();
    } else {
      await expect(reminders(page).getByText("On iPhone, reminders need the Home Screen icon")).toBeVisible();
      await sizes(page, reminders(page), `${look}: reminders in Safari`);
    }
  }

  // Dinners come after the phone is off again, so a run of the cron route never finds this household due.
  await seedDinnerOn(email, today, { name: "Slow cooker chili" });
  await seedDinnerOn(email, addDays(today, 1), { name: "Slow cooker stew" });
  await page.clock.setFixedTime(noonLosAngeles(today));
  for (const look of ["light", "dark"] as const) {
    await setLook(page, look);
    await page.goto("/week");
    await expect(card(page)).toBeVisible();
    await sizes(page, card(page), `${look}: the card`);
    await page.getByRole("button", { name: /Slow cooker chili/ }).first().click();
    await page.getByRole("dialog", { name: "Slow cooker chili" }).getByTestId("meal-ahead").getByRole("button", { name: "Edit" }).click();
    const sheet = page.getByRole("dialog", { name: "To do ahead" });
    await sizes(page, sheet, `${look}: the sheet`);
  }
});
