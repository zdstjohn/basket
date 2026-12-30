import { expect, test, type Page } from "@playwright/test";
import { createHousehold, joinAsPartner } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedPastDinner } from "./helpers/db";
import { getOrCreateWeek, setWeekMeal } from "../lib/db/queries/weeks";
import { getMyHousehold } from "../lib/db/queries/household";
import { prepFor } from "../lib/db/queries/meals";
import { todayIn, weekStartFor, type Day } from "../lib/domain/weeks";
import { addDays } from "../lib/week/format";

// The app registers its service worker on every screen; WebKit lets requests from a worker-controlled
// page skip page.route, and one test below fails a request on purpose.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
});

const DAY_IDS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const weekday = (ymd: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

/**
 * A dinner `daysAgo` days back from today (in the household's time zone), with a photo, and what tests need.
 * A favorite unless `favorite: false` (a one-off, with no ingredients).
 */
async function seedDinner(email: string, name: string, daysAgo: number, o: { favorite?: boolean } = {}) {
  const { mealId, date } = await seedPastDinner(email, {
    mealName: name,
    daysAgo,
    photoUrl: "https://images.example.test/soup.jpg",
    favorite: o.favorite,
  });
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  return { sb, household, meal: { id: mealId }, date };
}

const card = (page: Page) => page.getByTestId("verdict-card");
const monthDay = (ymd: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
const TACOS_URL = "https://www.allrecipes.com/recipe/fake-chicken-tacos";

/** The verdict rows as the database has them. "Saved." shows before the write lands, so callers poll this. */
async function verdictRows(sb: Awaited<ReturnType<typeof clientFor>>) {
  const { data } = await sb.from("meal_verdicts").select("eaten_on, status, votes").order("eaten_on");
  return (data ?? []).map((r) => ({ ...r, votes: Object.values((r.votes ?? {}) as Record<string, string>).sort() }));
}

const ORZO_INGREDIENTS = [{ canonical: "yellow onion", amount: 1, unit: "each", role: "produce" }];

/** An older favorite, never eaten, with an onion like the tacos. */
async function saveOrzo(sb: Awaited<ReturnType<typeof clientFor>>, householdId: string) {
  const { error } = await sb.from("meals").insert({
    household_id: householdId,
    name: "Lemon orzo",
    base_servings: 4,
    is_favorite: true,
    ingredients: ORZO_INGREDIENTS as never,
    prep: prepFor({ name: "Lemon orzo", steps: null, ingredients: ORZO_INGREDIENTS as never, method: null, total_minutes: null }) as never,
  });
  if (error) throw new Error(error.message);
}

/** An answer written straight to the database: one vote per person, in the order the people were made. */
async function answerDirectly(
  sb: Awaited<ReturnType<typeof clientFor>>,
  householdId: string,
  mealId: string,
  date: string,
  votes: ("up" | "down" | "skip")[],
) {
  const people = (await sb.from("people").select("id").eq("household_id", householdId).order("created_at")).data!;
  const { error } = await sb.from("meal_verdicts").insert({
    household_id: householdId,
    meal_id: mealId,
    eaten_on: date,
    status: "answered",
    votes: Object.fromEntries(people.map((p, i) => [p.id, votes[i]])),
  });
  if (error) throw new Error(error.message);
}

const favoriteRow = (page: Page, name: string) => page.getByTestId("favorite-row").filter({ hasText: name });

test("how was dinner: one tap for everyone, then Saved, then the card is gone for good", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page);
  const { sb, date } = await seedDinner(email, "Tuscan white bean soup", 1);
  await page.reload();

  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText(`How was ${weekday(date)}’s dinner?`);
  await expect(card(page)).toContainText("Tuscan white bean soup");
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  await page.screenshot({ path: `${shots}/verdict-card.png`, fullPage: true });

  await card(page).getByRole("button", { name: "Everyone liked it" }).click();
  const saved = page.getByTestId("verdict-saved");
  await expect(saved).toContainText("Saved. Everyone liked Tuscan white bean soup.");
  await expect(card(page)).toHaveCount(0);
  await page.screenshot({ path: `${shots}/verdict-saved.png` });

  // One row for the dinner, everybody up. ("Saved." shows at once; the write lands just after.)
  await expect
    .poll(() => verdictRows(sb))
    .toEqual([{ eaten_on: date, status: "answered", votes: ["up", "up", "up", "up", "up"] }]);

  // "Saved." lets go after about six seconds, and the dinner is not asked about again.
  await expect(saved).toHaveCount(0, { timeout: 12_000 });
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("a tap on a dinner while Saved shows opens that dinner, though the card then leaves", async ({ page }) => {
  const email = await createHousehold(page);
  const { household, date } = await seedDinner(email, "Tuscan white bean soup", 1);
  // A dinner on a tile below the card in this week's grid: tomorrow if it is still this week, else yesterday's soup.
  const today = todayIn(household.time_zone);
  const tomorrow = addDays(today, 1);
  const thisWeek = (ymd: string) => weekStartFor(new Date(`${ymd}T12:00:00Z`), household.week_start as Day, household.time_zone);
  const inWeek = thisWeek(tomorrow) === thisWeek(today);
  const target = inWeek ? await seedDinner(email, "Lemon orzo", -1) : null;
  const name = target ? "Lemon orzo" : "Tuscan white bean soup";
  const day = DAY_IDS[new Date(`${target ? target.date : date}T00:00:00Z`).getUTCDay()];
  await page.reload();

  await card(page).getByRole("button", { name: "Everyone liked it" }).click();
  await expect(page.getByTestId("verdict-saved")).toBeVisible();
  // Tap near the tile's bottom edge, well inside 6 s: if the card left at the touch, the grid would move up under the
  // finger and the tap would land below this tile.
  const tile = page.getByTestId(`day-row-${day}`).getByRole("button", { name: new RegExp(name) }).first();
  const box = (await tile.boundingBox())!;
  await tile.tap({ position: { x: box.width / 2, y: box.height - 6 } });
  await expect(page.getByRole("dialog", { name })).toBeVisible();
  await expect(page.getByTestId("verdict-saved")).toHaveCount(0);
});

test("not everyone: an answer for each person, the live line, Save, and Change", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page);
  const { sb } = await seedDinner(email, "Tuscan white bean soup", 1);
  await page.reload();

  await card(page).getByRole("button", { name: "Not everyone" }).click();
  const sheet = page.getByRole("dialog", { name: "Tuscan white bean soup" });
  await expect(sheet).toContainText("Who liked it? Answer for the kids too.");
  // Two people share a name, so each is written with their age.
  for (const name of ["Dad", "Mom", "Son", "Daughter (6)", "Daughter (4)"]) {
    const group = sheet.getByRole("radiogroup", { name, exact: true });
    await expect(group).toBeVisible();
    await expect(group.getByRole("radio", { name: "Liked it" })).toBeChecked();
  }
  await expect(sheet.locator("[aria-live=polite]")).toHaveText("Everyone liked it");

  await sheet.getByRole("radiogroup", { name: "Daughter (4)" }).getByRole("radio", { name: "Didn’t like" }).click();
  await expect(sheet.locator("[aria-live=polite]")).toHaveText("4 of 5 liked it");
  await sheet.getByRole("radiogroup", { name: "Son" }).getByRole("radio", { name: "Didn’t try" }).click();
  await expect(sheet.locator("[aria-live=polite]")).toHaveText("3 of 4 liked it · 1 didn’t try");
  await page.screenshot({ path: `${shots}/verdict-sheet.png` });

  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("verdict-saved")).toContainText("Saved. Tuscan white bean soup: 3 of 4 liked it · 1 didn’t try.");
  await expect.poll(async () => (await verdictRows(sb)).map((r) => r.votes)).toEqual([["down", "skip", "up", "up", "up"]]);

  // Change reopens the sheet with what was saved, and the new answer replaces the old one.
  await page.getByTestId("verdict-saved").getByRole("button", { name: "Change" }).click();
  const again = page.getByRole("dialog", { name: "Tuscan white bean soup" });
  await expect(again.getByRole("radiogroup", { name: "Daughter (4)" }).getByRole("radio", { name: "Didn’t like" })).toBeChecked();
  await again.getByRole("radiogroup", { name: "Daughter (4)" }).getByRole("radio", { name: "Liked it" }).click();
  await again.getByRole("radiogroup", { name: "Son" }).getByRole("radio", { name: "Liked it" }).click();
  await again.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("verdict-saved")).toContainText("Saved. Everyone liked Tuscan white bean soup.");
  // The words change at the tap; the sheet closes only once the write is in. The row is read after that, and polled,
  // since reading it straight after the words could still find the first answer.
  await expect(again).toHaveCount(0);
  await expect.poll(async () => (await verdictRows(sb)).map((r) => r.votes)).toEqual([["up", "up", "up", "up", "up"]]);
});

test("the meal sheet remembers: Last time, and Change", async ({ page }) => {
  const email = await createHousehold(page);
  const { sb, household, meal, date } = await seedDinner(email, "Tuscan white bean soup", 3);
  // Today's week row holds the same meal, so it can be opened from the week.
  const weekStart = weekStartFor(new Date(), household.week_start as Day, household.time_zone);
  const week = await getOrCreateWeek(sb, household.id, weekStart);
  const today = DAY_IDS[new Date(`${todayIn(household.time_zone)}T00:00:00Z`).getUTCDay()];
  await setWeekMeal(sb, week.id, today, "dinner", meal.id);
  const people = (await sb.from("people").select("id").eq("household_id", household.id)).data!;
  const votes = Object.fromEntries(people.map((p, i) => [p.id, i === 0 ? "down" : "up"]));
  await sb.from("meal_verdicts").insert({ household_id: household.id, meal_id: meal.id, eaten_on: date, status: "answered", votes });
  await page.reload();
  await expect(card(page)).toHaveCount(0);

  await page.getByTestId(`day-row-${today}`).getByRole("button").click();
  const sheet = page.getByRole("dialog", { name: "Tuscan white bean soup" });
  await expect(sheet.getByTestId("last-time")).toHaveText("Last time: 4 of 5 liked it");
  await sheet.getByRole("button", { name: "Change how it went" }).click();
  const change = page.getByRole("dialog").last();
  await change.getByRole("radiogroup", { name: "Dad" }).getByRole("radio", { name: "Liked it" }).click();
  await change.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByTestId("last-time")).toHaveText("Last time: Everyone liked it");
  await expect.poll(async () => (await verdictRows(sb)).map((r) => r.eaten_on)).toEqual([date]);
});

test("skip: the card goes, the skip is kept, and it does not come back", async ({ page }) => {
  const email = await createHousehold(page);
  // A one-off dinner, never saved as a favorite, is asked about too.
  const { sb } = await seedDinner(email, "Tuscan white bean soup", 1, { favorite: false });
  await page.reload();
  await card(page).getByRole("button", { name: "Skip" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(async () => (await sb.from("meal_verdicts").select("status")).data).toEqual([{ status: "skipped" }]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("nothing to ask: tonight's dinner and an old one show no card, and the week looks as before", async ({ page }) => {
  const email = await createHousehold(page);
  await seedDinner(email, "Tonight soup", 0);
  await seedDinner(email, "Old soup", 5);
  // Four days back is past the three days the card asks for.
  await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 4 });
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(page.getByTestId(/^day-row-/).first()).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("verdict-saved")).toHaveCount(0);
});

test("a save that fails puts the question back", async ({ page }) => {
  const email = await createHousehold(page);
  await seedDinner(email, "Tuscan white bean soup", 1);
  await page.reload();
  await page.route("**/rest/v1/meal_verdicts*", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue(),
  );
  await card(page).getByRole("button", { name: "Everyone liked it" }).click();
  await expect(card(page).getByRole("alert")).toHaveText("That didn’t save. Try again.");
  await expect(card(page).getByRole("button", { name: "Everyone liked it" })).toBeEnabled();

  // Back on the network, the same button works.
  await page.unroute("**/rest/v1/meal_verdicts*");
  await card(page).getByRole("button", { name: "Everyone liked it" }).click();
  await expect(page.getByTestId("verdict-saved")).toContainText("Saved.");
});

test("no signal: both answers and Skip are off and the card says so", async ({ page, context }) => {
  const email = await createHousehold(page);
  await seedDinner(email, "Tuscan white bean soup", 1);
  await page.reload();
  await expect(card(page)).toBeVisible();
  await context.setOffline(true);
  await expect(card(page)).toContainText("You’re offline. This will keep until you’re back.");
  await expect(card(page).getByRole("button", { name: "Everyone liked it" })).toBeDisabled();
  await expect(card(page).getByRole("button", { name: "Not everyone" })).toBeDisabled();
  await expect(card(page).getByRole("button", { name: "Skip" })).toBeDisabled();
  // It looks off too, as every disabled control does (the one :disabled rule in globals.css).
  await expect(card(page).getByRole("button", { name: "Skip" })).toHaveCSS("opacity", "0.45");
  await expect(card(page).getByRole("button", { name: "Not everyone" })).toHaveCSS("opacity", "0.45");
  await context.setOffline(false);
  await expect(card(page).getByRole("button", { name: "Everyone liked it" })).toBeEnabled();
  await expect(card(page).getByRole("button", { name: "Skip" })).toBeEnabled();
});

test("two phones: one answers, and the other phone's card goes without a reload", async ({ page, browser }) => {
  const email = await createHousehold(page);
  const { sb, meal } = await seedDinner(email, "Tuscan white bean soup", 1);
  const partner = await joinAsPartner(page, browser);
  try {
    await page.goto("/week");
    await expect(card(page)).toBeVisible();
    await expect(card(partner.page)).toBeVisible();
    // The other phone has to be listening before the answer goes in. "Live" is the channel saying it joined; the
    // database's change feed can take a moment longer to start sending, and an answer written in that moment is never
    // delivered. So a harmless write (the meal's own name again) goes first, and the test waits until the other phone
    // has re-read the verdicts because of it: from then on its feed is known to be flowing.
    await expect(partner.page.locator("[data-live=on]")).toBeVisible();
    await expect
      .poll(
        async () => {
          const reread = partner.page
            .waitForRequest((r) => r.url().includes("/rest/v1/meal_verdicts") && r.method() === "GET", { timeout: 2000 })
            .then(() => true, () => false);
          await sb.from("meals").update({ name: "Tuscan white bean soup" }).eq("id", meal.id);
          return reread;
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    await expect(card(partner.page)).toBeVisible();

    await card(page).getByRole("button", { name: "Everyone liked it" }).click();
    await expect(page.getByTestId("verdict-saved")).toContainText("Saved.");
    await expect(card(partner.page)).toHaveCount(0, { timeout: 5000 });
    await expect(partner.page.getByTestId("verdict-saved")).toHaveCount(0);
  } finally {
    await partner.context.close();
  }
});

test("both phones answer the same dinner: one row, no error on either", async ({ page, browser }) => {
  const email = await createHousehold(page);
  const { sb } = await seedDinner(email, "Tuscan white bean soup", 1);
  const partner = await joinAsPartner(page, browser);
  try {
    await page.goto("/week");
    await expect(card(page)).toBeVisible();
    await expect(card(partner.page)).toBeVisible();
    await expect(page.locator("[data-live=on]")).toBeVisible();
    await expect(partner.page.locator("[data-live=on]")).toBeVisible();
    // Both phones have the card up when each taps: neither may show an error.
    await Promise.all([
      card(page).getByRole("button", { name: "Everyone liked it" }).click(),
      card(partner.page).getByRole("button", { name: "Skip" }).click(),
    ]);
    await expect(page.getByText("That didn’t save")).toHaveCount(0);
    await expect(partner.page.getByText("That didn’t save")).toHaveCount(0);
    await expect.poll(async () => (await sb.from("meal_verdicts").select("status")).data).toHaveLength(1);
    // The answer wins over the skip, whichever came first.
    await expect.poll(async () => (await sb.from("meal_verdicts").select("status")).data?.[0]?.status).toBe("answered");
  } finally {
    await partner.context.close();
  }
});

test("layout: the card and its sheet fit at 360px, with every control at least 44px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const email = await createHousehold(page);
  await seedDinner(email, "Slow-cooker three-bean chili with cornbread dumplings and quick-pickled red onions", 1);
  await page.reload();
  await expect(card(page)).toBeVisible();

  // Measured once the sheet has stopped moving: mid-slide a 44px target can read 43.99997. The 0.01px allowance is the
  // same float noise, which the layout audit also rounds away.
  const MIN = 44 - 0.01;
  const fits = async (scope: ReturnType<Page["locator"]>) => {
    await expect
      .poll(() => page.evaluate(() => document
            .getAnimations()
            .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime as number)).length))
      .toBe(0);
    const width = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    expect(width.doc).toBeLessThanOrEqual(width.win);
    for (const b of [...(await scope.getByRole("button").all()), ...(await scope.getByRole("radio").all())]) {
      const box = await b.boundingBox();
      if (!box) continue;
      expect(box.width, await b.innerText()).toBeGreaterThanOrEqual(MIN);
      expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(MIN);
      expect(box.x + box.width).toBeLessThanOrEqual(width.win + 0.5);
    }
  };
  await fits(card(page));
  await card(page).getByRole("button", { name: "Not everyone" }).click();
  await fits(page.getByRole("dialog"));
});

test("Favorites in words: Everyone liked it, with the day it was last had", async ({ page }) => {
  const email = await createHousehold(page);
  const { date } = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 1 });
  await page.reload();

  await expect(card(page)).toContainText(`How was ${weekday(date)}’s dinner?`);
  await expect(card(page)).toContainText("Chicken tacos");
  await card(page).getByRole("button", { name: "Everyone liked it" }).click();
  await expect(page.getByTestId("verdict-saved")).toContainText("Saved.");
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  await page.goto("/favorites");
  await expect(favoriteRow(page, "Chicken tacos").getByTestId("favorite-made")).toHaveText(
    `Everyone liked it · last had ${monthDay(date)}`,
  );
});

test("Favorites in words: 4 of 5, and the meal sheet's Last time and Change", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page);
  const { date } = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 1 });
  // The same meal is on tonight too, so it can be opened from the week.
  await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 0 });
  await page.reload();

  await card(page).getByRole("button", { name: "Not everyone" }).click();
  const sheet = page.getByRole("dialog", { name: "Chicken tacos" });
  for (const name of ["Dad", "Mom", "Son", "Daughter (6)", "Daughter (4)"]) {
    await expect(sheet.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: "Liked it" })).toBeChecked();
  }
  await sheet.getByRole("radiogroup", { name: "Daughter (4)" }).getByRole("radio", { name: "Didn’t like" }).click();
  await expect(sheet.locator("[aria-live=polite]")).toHaveText("4 of 5 liked it");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);

  await page.goto("/favorites");
  await expect(favoriteRow(page, "Chicken tacos").getByTestId("favorite-made")).toHaveText(
    `4 of 5 liked it · last had ${monthDay(date)}`,
  );
  await page.screenshot({ path: `${shots}/favorites-verdict.png` });

  await page.goto("/week");
  const today = DAY_IDS[new Date(`${addDays(date, 1)}T00:00:00Z`).getUTCDay()];
  await page.getByTestId(`day-row-${today}`).getByRole("button", { name: /Chicken tacos/ }).first().click();
  const meal = page.getByRole("dialog", { name: "Chicken tacos" });
  await expect(meal.getByTestId("last-time")).toHaveText("Last time: 4 of 5 liked it");
  await meal.getByRole("button", { name: "Change how it went" }).click();
  const change = page.getByRole("dialog").last();
  await change.getByRole("radiogroup", { name: "Daughter (4)" }).getByRole("radio", { name: "Liked it" }).click();
  await change.getByRole("button", { name: "Save" }).click();
  await expect(meal.getByTestId("last-time")).toHaveText("Last time: Everyone liked it");
});

test("Favorites in words: a skipped dinner is still made once", async ({ page }) => {
  const email = await createHousehold(page);
  const { date } = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 1 });
  await page.reload();
  await card(page).getByRole("button", { name: "Skip" }).click();
  await expect(card(page)).toHaveCount(0);
  const sb = await clientFor(email);
  await expect.poll(async () => (await verdictRows(sb)).map((r) => r.status)).toEqual(["skipped"]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  await page.goto("/favorites");
  await expect(favoriteRow(page, "Chicken tacos").getByTestId("favorite-made")).toHaveText(
    `Made once · last had ${monthDay(date)}`,
  );
});

test("a meal most disliked twice goes to the end of Favorites, and search still says how it went", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page);
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  // An older favorite that was never answered: newest first would put the tacos above it. It has an onion, as the
  // tacos do, so one search finds both.
  await saveOrzo(sb, household.id);
  const older = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 2, sourceUrl: TACOS_URL });
  const newer = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 1, sourceUrl: TACOS_URL });
  expect(newer.mealId).toBe(older.mealId);
  await page.reload();

  // Yesterday is asked first, then the day before; three of five didn't like it each time.
  for (const date of [newer.date, older.date]) {
    await expect(card(page)).toContainText(`How was ${weekday(date)}’s dinner?`);
    await card(page).getByRole("button", { name: "Not everyone" }).click();
    const sheet = page.getByRole("dialog", { name: "Chicken tacos" });
    for (const name of ["Dad", "Mom", "Son"]) {
      await sheet.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: "Didn’t like" }).click();
    }
    await expect(sheet.locator("[aria-live=polite]")).toHaveText("2 of 5 liked it");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId("verdict-saved")).toContainText("Saved. Chicken tacos: 2 of 5 liked it.");
    // "Saved." lets go at the next tap anywhere else, and the next dinner is asked about.
    await page.getByRole("heading", { name: "This week" }).click();
    await expect(page.getByTestId("verdict-saved")).toHaveCount(0);
  }
  await expect(card(page)).toHaveCount(0);
  await expect
    .poll(async () => (await verdictRows(sb)).map((r) => [r.eaten_on, r.status, r.votes.join(" ")]))
    .toEqual([
      [older.date, "answered", "down down down up up"],
      [newer.date, "answered", "down down down up up"],
    ]);

  await page.goto("/favorites");
  const rows = page.getByTestId("favorite-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("Chicken tacos");
  await expect(rows.last().getByTestId("favorite-made")).toHaveText(`2 of 5 liked it · last had ${monthDay(newer.date)}`);
  await expect(rows.first()).toContainText("Lemon orzo");
  // A search keeps the saved order (newest first), so the tacos are back on top.
  await page.getByLabel("Search favorites").fill("onion");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Chicken tacos");
  await expect(rows.last()).toContainText("Lemon orzo");

  const today = DAY_IDS[new Date(`${addDays(newer.date, 1)}T00:00:00Z`).getUTCDay()];
  await page.goto(`/week/add?day=${today}&slot=dinner`);
  await page.getByLabel(/What.s for dinner\?/).fill("tacos");
  await page.getByRole("button", { name: "Search recipes" }).click();
  const result = page.getByRole("button", { name: /^Chicken tacos · Allrecipes/ });
  await expect(result.getByTestId("result-made")).toHaveText(
    `You’ve made this. 2 of 5 liked it · last had ${monthDay(newer.date)}`,
  );
  await expect(result).toHaveAccessibleName(/You’ve made this\. 2 of 5 liked it/);
  // Only a recipe this household has eaten says so.
  await expect(page.getByTestId("result-made")).toHaveCount(1);
  await page.screenshot({ path: `${shots}/search-made.png` });
});

test("a didn’t-try answer keeps its date in view on a 360px Favorites tile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const email = await createHousehold(page);
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  // Five days back: past the card's three days, so only Favorites shows it.
  const { mealId, date } = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 5 });
  await answerDirectly(sb, household.id, mealId, date, ["up", "up", "up", "down", "skip"]);

  await page.goto("/favorites");
  const made = favoriteRow(page, "Chicken tacos").getByTestId("favorite-made");
  await expect(made).toHaveText(`3 of 4 liked it · 1 didn’t try · last had ${monthDay(date)}`);
  const rest = made.getByText(`last had ${monthDay(date)}`, { exact: true });
  await expect(rest).toBeVisible();
  // Not clipped: the line shows all it holds, the date sits inside it, and the tile is inside the screen.
  const clip = await made.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(clip.scroll).toBeLessThanOrEqual(clip.client);
  // At today's sizes this line takes two lines on a 140px tile, so a two-line clamp would not yet cut it; a longer
  // line would. The line is never clamped, whatever it holds.
  expect(await made.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-line-clamp"))).toBe("none");
  const line = (await made.boundingBox())!;
  const box = (await rest.boundingBox())!;
  expect(box.height).toBeGreaterThan(0);
  expect(box.y + box.height).toBeLessThanOrEqual(line.y + line.height + 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(line.x + line.width + 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(360);
});

test("if how dinners went can’t be read, Favorites and search look as they did before", async ({ page }) => {
  const email = await createHousehold(page);
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  await saveOrzo(sb, household.id);
  // Disliked by most twice: with the answers read, the tacos would go last and search would say so.
  const a = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 5, sourceUrl: TACOS_URL });
  const b = await seedPastDinner(email, { mealName: "Chicken tacos", daysAgo: 6, sourceUrl: TACOS_URL });
  await answerDirectly(sb, household.id, a.mealId, a.date, ["down", "down", "down", "up", "up"]);
  await answerDirectly(sb, household.id, b.mealId, b.date, ["down", "down", "down", "up", "up"]);

  let aborted = 0;
  await page.route("**/rest/v1/meal_verdicts*", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    aborted++;
    return route.abort();
  });

  // By its tab: a phone that opens straight on Favorites is sent them by the server, which can read the answers.
  await page.goto("/household");
  await page.getByRole("link", { name: "Favorites" }).click();
  await page.waitForURL("**/favorites");
  const rows = page.getByTestId("favorite-row");
  await expect(rows).toHaveCount(2);
  await expect.poll(() => aborted).toBeGreaterThan(0);
  // Saved order (newest first), and the words from before this change.
  await expect(rows.first()).toContainText("Chicken tacos");
  await expect(rows.first().getByTestId("favorite-made")).toHaveText("Made once");
  await expect(rows.last()).toContainText("Lemon orzo");
  await expect(rows.last().getByTestId("favorite-made")).toHaveText("Not made yet");
  // No error on the screen (Next's empty route announcer is an alert too, so the words are checked).
  await expect(page.getByText("Couldn’t load your favorites.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);

  aborted = 0;
  const today = DAY_IDS[new Date(`${addDays(a.date, 5)}T00:00:00Z`).getUTCDay()];
  await page.goto(`/week/add?day=${today}&slot=dinner`);
  await expect.poll(() => aborted).toBeGreaterThan(0);
  await page.getByLabel(/What.s for dinner\?/).fill("tacos");
  await page.getByRole("button", { name: "Search recipes" }).click();
  await expect(page.getByRole("button", { name: /^Chicken tacos · Allrecipes/ })).toBeVisible();
  await expect(page.getByTestId("result-made")).toHaveCount(0);
});
