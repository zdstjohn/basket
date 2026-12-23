import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedFavorites } from "./helpers/db";
import { waitForWorkerReady } from "./helpers/worker";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { setLook } from "./helpers/look";
import { signInAs, uniqueEmail } from "./helpers/auth";
import { addFavoriteToDay, seedDinnerOnDay } from "./helpers/flows-a";
import { inviteLink, listTotal, openItemSheet, openList } from "./helpers/flows-b";
import { dollarsToCents } from "./helpers/fred-meyer";
import { getMyHousehold } from "../lib/db/queries/household";
import { saveStaple } from "../lib/db/queries/list";
import { getOrCreateWeek, listWeekMeals, setWeekMeal } from "../lib/db/queries/weeks";
import { dinnerDate, weekStartFor, type Day } from "../lib/domain/weeks";
import type { Meal } from "../lib/domain/types";
import { jambalaya, pilaf, ratatouille } from "../lib/fixtures/plan";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other add-meal specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday, so the next open night is Sunday unless a test plans it.
test.beforeEach(async ({ page }, testInfo) => {
  // android-small runs only the 360 px check (it is the small phone that check is for).
  test.skip(testInfo.project.name === "android-small" && !testInfo.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

const DAYS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");
/** Noon in Los Angeles on that day of this week, plus `ms`. */
const noonOn = (day: Day, ms = 0) => new Date(noonLosAngeles(dinnerDate(thisWeekStart(), day)).getTime() + ms);
const SAFE_WORDS = /safe|nut-free|free of|no allergens/i;

// ---------------------------------------------------------------------------------------------------------------
// The screens

const useUpLine = (page: Page) => page.getByTestId("use-up-line");
const dayRow = (page: Page, day: Day) => page.getByTestId(`day-row-${day}`);
const foodBox = (page: Page) => page.getByLabel("Add a food");
const addButton = (page: Page) => page.getByRole("button", { name: "Add", exact: true });
const chips = (page: Page) => page.getByRole("list", { name: "Using up" }).getByRole("listitem");
const chip = (page: Page, food: string) => chips(page).filter({ hasText: food });
const removeChip = (page: Page, food: string) => page.getByRole("button", { name: `Remove ${food}`, exact: true });
const dinners = (page: Page) => page.getByTestId("use-up-dinner");
const dinner = (page: Page, name: string) => dinners(page).filter({ hasText: name });
/** A dinner's "+": its name says the night and, for an allergen dinner, the flag. */
const plus = (page: Page, name: string) => dinner(page, name).getByRole("button", { name: new RegExp(`^Add ${name} to `) });
const searchLink = (page: Page) => page.getByRole("link", { name: "Search recipes with these" });
const warning = (page: Page) => page.getByRole("dialog", { name: "Allergy" });
const listRow = (page: Page, name: string) => page.getByTestId("list-row").filter({ hasText: name });
const skippedRow = (page: Page, name: string) => page.getByTestId("skipped").getByTestId("list-row").filter({ hasText: name });
const backToast = (page: Page) => page.getByTestId("use-up-back");
const cents = async (l: Locator) => dollarsToCents(await l.textContent());

async function openUseUp(page: Page) {
  await page.goto("/week/use-up");
  await expect(page.getByRole("heading", { name: "Use it up" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What’s about to go bad?" })).toBeVisible();
}

/** Types a food and taps Add; waits for its chip unless told the add is refused. */
async function addFood(page: Page, food: string, o: { expectChip?: boolean } = {}) {
  await foodBox(page).fill(food);
  await addButton(page).click();
  if (o.expectChip ?? true) await expect(chip(page, food.trim().toLowerCase())).toBeVisible();
}

/** Opens "Skipped, you have them" (a no-op when it is open already). */
async function openSkipped(page: Page) {
  const details = page.getByTestId("skipped");
  await expect(details).toBeVisible();
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
}

/** Opens a skipped row's sheet and taps "I need it". */
async function needIt(page: Page, name: string) {
  await openSkipped(page);
  const sheet = await openItemSheet(page, name);
  await sheet.getByRole("button", { name: "I need it" }).click();
}

/** Waits until the list has priced what is on it: its total is above $0 and holds still for a second. */
async function listPriced(page: Page) {
  await expect
    .poll(
      async () => {
        const a = await cents(listTotal(page));
        await page.waitForTimeout(1000);
        return a > 0 && a === (await cents(listTotal(page)));
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

/** Records every request to a route that costs money (search, estimates, Kroger, AI drafts, new recipes). */
function watchPaid(page: Page): string[] {
  const paid: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (/\/api\/(recipes\/search|estimates|kroger\/match|meals\/draft|plan\/new-recipes)/.test(u)) paid.push(u);
  });
  return paid;
}

/** Measures where controls rest: a sheet grows in and a tapped button springs back, so wait for those first. */
async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => (a instanceof CSSAnimation || a instanceof CSSTransition) && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

async function expectBig(controls: Locator[]) {
  if (controls.length > 0) await settled(controls[0].page());
  for (const c of controls) {
    const box = await c.boundingBox();
    expect(box, "a control on screen").not.toBeNull();
    // To a hundredth of a pixel: a sheet that has grown in can rest at 43.99997 px from its spring's float maths.
    expect(Math.round(box!.width * 100) / 100).toBeGreaterThanOrEqual(44);
    expect(Math.round(box!.height * 100) / 100).toBeGreaterThanOrEqual(44);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The database (each test user's own session)

type Sb = Awaited<ReturnType<typeof clientFor>>;
const clients = new Map<string, Promise<Sb>>();
const db = (email: string): Promise<Sb> => {
  if (!clients.has(email)) clients.set(email, clientFor(email));
  return clients.get(email)!;
};

async function thisWeek(email: string) {
  const sb = await db(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  return { sb, household, week };
}

/** Puts foods on Use it up straight in the database, one at a time so they keep their order. */
async function seedFoods(email: string, foods: string[]) {
  const { sb, household, week } = await thisWeek(email);
  for (const food of foods) {
    const { error } = await sb.from("week_use_up").insert({ household_id: household.id, week_id: week.id, food });
    if (error) throw new Error(`${food}: ${error.message}`);
  }
}

async function storedFoods(email: string): Promise<string[]> {
  const { sb, week } = await thisWeek(email);
  const { data, error } = await sb.from("week_use_up").select("food").eq("week_id", week.id);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.food);
}
const foodCount = async (email: string) => (await storedFoods(email)).length;

async function dinnerDays(email: string): Promise<Day[]> {
  const { sb, week } = await thisWeek(email);
  return (await listWeekMeals(sb, week.id))
    .filter((r) => r.slot === "dinner")
    .map((r) => r.day as Day)
    .sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
}

/** The partner's phone: a second signed-in context in the same household, whose email the test keeps. */
async function partnerOf(owner: Page, browser: Browser): Promise<{ context: BrowserContext; page: Page; email: string }> {
  const url = await inviteLink(owner);
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: "block" });
  await routeFoodImages(context);
  const page = await context.newPage();
  await pinToday(page, "sun");
  const email = uniqueEmail("partner");
  await signInAs(page, email);
  await page.goto(url);
  await expect(page).toHaveURL(/\/week$/);
  return { context, page, email };
}

/** Holds back what the server says over realtime while `hold.on` is set, so this phone goes stale on purpose. */
async function holdRealtime(page: Page): Promise<{ on: boolean }> {
  const hold = { on: false };
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!hold.on) ws.send(m);
    });
  });
  return hold;
}

const withAllergy = (name: string, age: number, allergies: string[]): PersonInput[] =>
  FAMILY.map((p) => (p.name === name && p.age === age ? { ...p, allergies } : p));

// ---------------------------------------------------------------------------------------------------------------
// The brief's tests

test("add foods, see the dinners that use them, and put one on the next open night", async ({ page }) => {
  const email = await createHousehold(page, "useup-add");
  await seedFavorites(email, [ratatouille, jambalaya, pilaf].map((meal) => ({ meal })));
  const paid = watchPaid(page);

  await page.goto("/week");
  await expect(useUpLine(page)).toContainText("Something about to go bad?");
  await useUpLine(page).getByRole("link", { name: "Use it up" }).click();
  await expect(page).toHaveURL(/\/week\/use-up$/);
  await expect(page.getByRole("heading", { name: "What’s about to go bad?" })).toBeVisible();

  await addFood(page, "zucchini");
  await addFood(page, "Bell peppers");
  await expect(chips(page)).toHaveCount(2);
  await expect(chip(page, "zucchini")).toBeVisible();
  await expect(chip(page, "bell peppers")).toBeVisible();

  await expect(dinners(page)).toHaveCount(2);
  await expect(dinners(page).nth(0)).toContainText("Ratatouille with brie");
  await expect(dinners(page).nth(0).getByTestId("use-up-uses")).toHaveText("Uses 2: zucchini, bell peppers");
  await expect(dinners(page).nth(1)).toContainText("Chicken sausage jambalaya");
  await expect(dinners(page).nth(1).getByTestId("use-up-uses")).toHaveText("Uses 1: bell peppers");
  await expect(dinner(page, "Broccolini quinoa pilaf")).toHaveCount(0);
  expect(paid).toEqual([]);

  await page.getByRole("button", { name: "Add Ratatouille with brie to Sunday", exact: true }).click();
  await expect(page.getByText("Added Ratatouille with brie to Sunday.")).toBeVisible();
  expect(paid).toEqual([]);

  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(dayRow(page, "sun")).toContainText("Ratatouille with brie");
  await expect(useUpLine(page)).toContainText("Using up: zucchini, bell peppers");
  await expect(useUpLine(page).getByRole("link", { name: "Change what you’re using up" })).toHaveText("Change");
  expect(await dinnerDays(email)).toEqual(["sun"]);
});

test("the list: a food being used up is skipped, and I need it brings it back with its price", async ({ page, context }) => {
  const email = await createHousehold(page, "useup-list");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });

  await openList(page);
  await listPriced(page);
  await expect(listRow(page, "Zucchini").getByTestId("row-total")).toHaveText(/\$/);
  const zucchini = await cents(listRow(page, "Zucchini").getByTestId("row-total"));
  const before = await cents(listTotal(page));
  expect(zucchini).toBeGreaterThan(0);

  await seedFoods(email, ["zucchini"]);
  await expect.poll(() => cents(listTotal(page)), { timeout: 5000 }).toBe(before - zucchini);
  await openSkipped(page);
  await expect(skippedRow(page, "Zucchini")).toContainText("· using it up");
  await expect(skippedRow(page, "Zucchini").getByTestId("row-total")).toHaveCount(0);
  await expect(listRow(page, "Eggplant")).toBeVisible();
  await expect(skippedRow(page, "Eggplant")).toHaveCount(0);

  await needIt(page, "Zucchini");
  await expect(backToast(page)).toHaveText("Zucchini is back on the list and off Use it up.");
  await expect(skippedRow(page, "Zucchini")).toHaveCount(0);
  // Back to buy, with its price, and the total is back up by it.
  await expect(listRow(page, "Zucchini").getByTestId("row-total")).toHaveText(/\$/);
  expect(await cents(listRow(page, "Zucchini").getByTestId("row-total"))).toBe(zucchini);
  await expect.poll(() => cents(listTotal(page)), { timeout: 5000 }).toBe(before);
  await expect(listRow(page, "Zucchini")).not.toContainText("using it up");
  expect(await foodCount(email)).toBe(0);

  // A stored "I have it" flag as well: one tap of I need it clears both.
  const eggplant = await openItemSheet(page, "Eggplant");
  await eggplant.getByRole("button", { name: "I have it" }).click();
  // The Skipped list left the screen when Zucchini went back, so it comes back closed.
  await openSkipped(page);
  await expect(skippedRow(page, "Eggplant")).toBeVisible();
  await seedFoods(email, ["eggplant"]);
  await openSkipped(page);
  await expect(skippedRow(page, "Eggplant")).toContainText("· using it up", { timeout: 5000 });
  await needIt(page, "Eggplant");
  await expect(skippedRow(page, "Eggplant")).toHaveCount(0);
  await expect(listRow(page, "Eggplant").getByTestId("row-total")).toHaveText(/\$/);
  expect(await foodCount(email)).toBe(0);
  const { sb, week } = await thisWeek(email);
  await expect
    .poll(async () => (await sb.from("week_item_state").select("have_it").eq("week_id", week.id).eq("item_key", "eggplant")).data?.[0]?.have_it)
    .toBe(false);

  // Offline in the shop: nothing is sent, it says why, and there is no Retry (Retry could not help).
  await seedFoods(email, ["celery"]);
  await openSkipped(page);
  await expect(skippedRow(page, "Celery")).toContainText("· using it up", { timeout: 5000 });
  await context.setOffline(true);
  await needIt(page, "Celery");
  await expect(backToast(page)).toHaveText("You’re offline. Connect to put this back on the list.");
  await expect(page.getByText("Couldn’t save. Try again.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(skippedRow(page, "Celery")).toContainText("· using it up");
  await context.setOffline(false);
  expect(await storedFoods(email)).toEqual(["celery"]);
});

test("two phones: a food added on one is skipped on the other's list, and I need it there takes it off", async ({ page, browser }) => {
  const email = await createHousehold(page, "useup-two");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  const partner = await partnerOf(page, browser);
  await partner.page.goto("/list");
  await expect(partner.page.getByRole("heading", { name: "Shopping list" })).toBeVisible();
  await expect(partner.page.locator('[data-live="on"]')).toBeAttached();
  await expect(listRow(partner.page, "Brie")).toBeVisible();

  await openUseUp(page);
  await expect(page.locator('[data-live="on"]')).toBeAttached();
  await addFood(page, "brie");

  await openSkipped(partner.page);
  await expect(skippedRow(partner.page, "Brie")).toContainText("· using it up", { timeout: 5000 });

  await needIt(partner.page, "Brie");
  await expect(backToast(partner.page)).toHaveText("Brie is back on the list and off Use it up.");
  await expect(chip(page, "brie")).toHaveCount(0, { timeout: 5000 });
  await expect(page.getByText("Add what won’t last, and we’ll find dinners that use it.")).toBeVisible();
  expect(await foodCount(email)).toBe(0);
  await partner.context.close();
});

test("repeats, the limit of 12 and the race for the last place", async ({ page, browser }) => {
  const email = await createHousehold(page, "useup-limit");
  const partner = await partnerOf(page, browser);
  await openUseUp(page);
  await addFood(page, "zucchini");
  await addFood(page, "Zucchini", { expectChip: false });
  await expect(page.getByText("That’s already here.")).toBeVisible();
  await expect(chips(page)).toHaveCount(1);
  expect(await foodCount(email)).toBe(1);

  await seedFoods(email, ["kale", "brie", "celery", "eggplant", "spinach", "basil", "cilantro", "milk", "yogurt", "tofu"]);
  expect(await foodCount(email)).toBe(11);

  // The 12th and 13th at the same moment, from two people: the database lets exactly one in.
  const [{ household, week }, psb] = await Promise.all([thisWeek(email), db(partner.email)]);
  const osb = await db(email);
  const results = await Promise.all([
    osb.from("week_use_up").insert({ household_id: household.id, week_id: week.id, food: "mushrooms" }),
    psb.from("week_use_up").insert({ household_id: household.id, week_id: week.id, food: "leeks" }),
  ]);
  const failed = results.filter((r) => r.error);
  expect(failed).toHaveLength(1);
  expect(failed[0].error?.code).toBe("23514");
  expect(failed[0].error?.message).toContain("use_up_full");
  expect(await foodCount(email)).toBe(12);

  await page.reload();
  await expect(chips(page)).toHaveCount(12);
  await expect(foodBox(page)).toBeDisabled();
  await expect(addButton(page)).toBeDisabled();
  await expect(page.getByText("That’s 12. Take one off to add another.")).toBeVisible();

  // × still works at 12.
  await removeChip(page, "kale").click();
  await expect(chips(page)).toHaveCount(11);
  await expect(foodBox(page)).toBeEnabled();
  await expect(addButton(page)).toBeEnabled();
  expect(await foodCount(email)).toBe(11);
  await partner.context.close();
});

test("the race for the 12th from two screens: one gets it, the other is told and keeps what it typed", async ({ page, browser }) => {
  const email = await createHousehold(page, "useup-race");
  const partner = await partnerOf(page, browser);
  await seedFoods(email, ["zucchini", "kale", "brie", "celery", "eggplant", "spinach", "basil", "cilantro", "milk", "yogurt", "tofu"]);
  await openUseUp(page);
  await openUseUp(partner.page);
  await expect(chips(page)).toHaveCount(11);
  await expect(chips(partner.page)).toHaveCount(11);

  await foodBox(page).fill("mushrooms");
  await foodBox(partner.page).fill("leeks");
  await Promise.all([addButton(page).click(), addButton(partner.page).click()]);

  await expect.poll(() => foodCount(email)).toBe(12);
  const stored = await storedFoods(email);
  const won = stored.includes("mushrooms") ? "mushrooms" : "leeks";
  expect(stored.filter((f) => f === "mushrooms" || f === "leeks")).toEqual([won]);
  const [winner, loser, lost] = won === "mushrooms" ? [page, partner.page, "leeks"] : [partner.page, page, "mushrooms"];
  await expect(chip(winner, won)).toBeVisible();
  // The loser is told, its food has no chip, and what it typed is still in the box.
  await expect(loser.getByText("That’s 12. Take one off to add another.")).toBeVisible();
  await expect(chip(loser, lost)).toHaveCount(0);
  await expect(chip(loser, won)).toBeVisible({ timeout: 5000 });
  await expect(foodBox(loser)).toHaveValue(lost);
  await partner.context.close();
});

test("Search recipes with these fills the box and waits for a tap", async ({ page }) => {
  const email = await createHousehold(page, "useup-search");
  await seedFoods(email, ["chicken"]);
  const paid = watchPaid(page);
  await openUseUp(page);
  await expect(chip(page, "chicken")).toBeVisible();
  await expect(page.getByText("Opens Sunday’s search with these typed in. Nothing is searched until you tap Search.")).toBeVisible();

  await searchLink(page).click();
  await expect(page).toHaveURL(/\/week\/add\?day=sun&slot=dinner$/);
  const box = page.getByLabel(/What.s for dinner\?/);
  await expect(box).toHaveValue("chicken");
  await page.waitForTimeout(2000);
  expect(paid).toEqual([]);

  await box.fill("");
  await box.fill("tacos");
  await page.getByRole("button", { name: "Search recipes" }).click();
  const tacos = page.getByTestId("result-card").filter({ has: page.getByTestId("result-title").getByText("Chicken tacos", { exact: true }) });
  await expect(tacos.getByTestId("result-uses-up")).toHaveText("Uses up: chicken");
  expect(paid.filter((u) => u.includes("/api/recipes/search"))).toHaveLength(1);

  // Opened straight from an address with q: the box is filled, and still nothing is searched before the tap.
  const before = paid.length;
  await page.goto("/week/add?day=sun&slot=dinner&q=chicken%20zucchini");
  await expect(page.getByLabel(/What.s for dinner\?/)).toHaveValue("chicken zucchini");
  await page.waitForTimeout(2000);
  expect(paid.slice(before)).toEqual([]);
});

test("search: an allergen card still says what it uses up, but is never moved up for it", async ({ page }) => {
  const email = await createHousehold(page, "useup-boost");
  await seedFoods(email, ["rice"]);
  const sb = await db(email);
  const order = async () => {
    await page.goto("/week/add?day=sun&slot=dinner");
    await page.getByLabel(/What.s for dinner\?/).fill("tacos");
    await page.getByRole("button", { name: "Search recipes" }).click();
    await expect(page.getByTestId("result-card").filter({ hasText: "Easy taco bowls" })).toBeVisible();
    const fits = page.getByRole("radio", { name: "Fits this week" });
    if (!(await fits.isChecked())) await fits.click();
    await expect(fits).toBeChecked();
    const titles = await page.getByTestId("result-title").allTextContents();
    return { bowls: titles.indexOf("Easy taco bowls"), tacos: titles.indexOf("Chicken tacos") };
  };

  // Son is allergic to beef: the bowls use up the rice, say so and carry the flag, but stay behind the tacos.
  expect((await sb.from("people").update({ allergies: ["ground beef"] }).eq("name", "Son")).error).toBeNull();
  const flagged = await order();
  const bowls = page.getByTestId("result-card").filter({ hasText: "Easy taco bowls" });
  await expect(bowls.getByTestId("result-uses-up")).toHaveText("Uses up: rice");
  await expect(bowls.getByTestId("result-flag")).toContainText("Ground beef allergy: Son");
  expect(flagged.tacos).toBeGreaterThanOrEqual(0);
  expect(flagged.bowls).toBeGreaterThan(flagged.tacos);
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);

  // The same search with no allergy: the bowls are moved up for the rice.
  expect((await sb.from("people").update({ allergies: [] }).eq("name", "Son")).error).toBeNull();
  const plain = await order();
  expect(plain.bowls).toBeLessThan(plain.tacos);
});

test("allergies: an allergen dinner is listed with its flag, and + asks before anything is written", async ({ page }) => {
  test.slow(); // onboarding with an allergy, then two phones' worth of changes
  const hold = await holdRealtime(page);
  const email = await createHousehold(page, "useup-allergy", withAllergy("Daughter", 4, ["brie"]));
  await seedFavorites(email, [ratatouille, jambalaya].map((meal) => ({ meal })));
  await openUseUp(page);
  await addFood(page, "zucchini");
  await addFood(page, "bell peppers");

  await expect(dinners(page).nth(0)).toContainText("Ratatouille with brie");
  await expect(dinners(page).nth(0).getByTestId("result-flag")).toContainText("Daughter (4)");
  await expect(plus(page, "Ratatouille with brie")).toHaveAccessibleName(/^Add Ratatouille with brie to Sunday, .*Daughter \(4\)/);
  await expect(dinner(page, "Chicken sausage jambalaya").getByTestId("result-flag")).toHaveCount(0);

  await plus(page, "Ratatouille with brie").click();
  await expect(warning(page)).toBeVisible();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Daughter (4)");
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);
  expect(await dinnerDays(email)).toEqual([]);
  await warning(page).getByRole("button", { name: "Pick a different dinner" }).click();
  await expect(warning(page)).toHaveCount(0);
  expect(await dinnerDays(email)).toEqual([]);

  await plus(page, "Ratatouille with brie").click();
  await expect(warning(page)).toBeVisible();
  await warning(page).getByRole("button", { name: "Add anyway" }).click();
  await expect(page.getByText("Added Ratatouille with brie to Sunday.")).toBeVisible();
  expect(await dinnerDays(email)).toEqual(["sun"]);

  // A stale phone: the other phone gives Son an allergy this one never hears of. The jambalaya's tile shows no flag,
  // but + reads the people fresh and warns, naming Son, and Monday stays empty.
  hold.on = true;
  const sb = await db(email);
  expect((await sb.from("people").update({ allergies: ["chicken thighs"] }).eq("name", "Son")).error).toBeNull();
  await expect(dinner(page, "Chicken sausage jambalaya").getByTestId("result-flag")).toHaveCount(0);
  await plus(page, "Chicken sausage jambalaya").click();
  await expect(warning(page)).toBeVisible();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Chicken thighs allergy: Son");
  expect(await dinnerDays(email)).toEqual(["sun"]);
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);
  await warning(page).getByRole("button", { name: "Pick a different dinner" }).click();
  expect(await dinnerDays(email)).toEqual(["sun"]);

  // The warning grows while it is open: Add anyway shows the new warning instead of writing.
  await plus(page, "Chicken sausage jambalaya").click();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Chicken thighs allergy: Son");
  await expect(warning(page).getByTestId("allergy-box")).not.toContainText("Daughter (4)");
  expect((await sb.from("people").update({ allergies: ["brie", "celery"] }).eq("name", "Daughter").eq("age", 4)).error).toBeNull();
  await warning(page).getByRole("button", { name: "Add anyway" }).click();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Daughter (4)");
  expect(await dinnerDays(email)).toEqual(["sun"]);
  await warning(page).getByRole("button", { name: "Add anyway" }).click();
  await expect(page.getByText("Added Chicken sausage jambalaya to Monday.")).toBeVisible();
  expect(await dinnerDays(email)).toEqual(["sun", "mon"]);
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);

  hold.on = false;
  await page.goto("/week");
  await expect(dayRow(page, "sun")).toContainText("Ratatouille with brie");
  await expect(dayRow(page, "sun")).toContainText("Daughter (4)");
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);
});

test("past midnight with the screen open: + never writes the night gone by", async ({ page }) => {
  const email = await createHousehold(page, "useup-midnight");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await seedFoods(email, ["zucchini"]);
  await openUseUp(page);
  await expect(plus(page, "Ratatouille with brie")).toHaveAccessibleName("Add Ratatouille with brie to Sunday");

  // Five minutes past midnight: Sunday is behind us.
  await page.clock.setFixedTime(noonOn("mon", -(11 * 60 + 55) * 60_000));
  await plus(page, "Ratatouille with brie").click();
  await expect(page.getByText("Added Ratatouille with brie to Monday.")).toBeVisible();
  expect(await dinnerDays(email)).toEqual(["mon"]);
});

test("a full week: every + is off and it says why", async ({ page }) => {
  const email = await createHousehold(page, "useup-full");
  for (const d of DAYS) await seedDinnerOnDay(email, d, { name: `Planned ${d}` });
  await seedFavorites(email, [{ meal: ratatouille }]);
  await openUseUp(page);
  await addFood(page, "zucchini");
  await expect(dinners(page)).toHaveCount(1);
  for (const b of await dinners(page).getByRole("button", { name: /^Add / }).all()) await expect(b).toBeDisabled();
  await expect(page.getByText("Every night this week has a dinner. Take one off to make room.")).toBeVisible();
  await expect(searchLink(page)).toHaveCount(0);
});

test("offline: nothing on Use it up can be changed, and it says so", async ({ page, context }) => {
  const email = await createHousehold(page, "useup-offline");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  await seedFoods(email, ["zucchini"]);
  await openUseUp(page);
  await expect(chip(page, "zucchini")).toBeVisible();
  await expect(dinners(page)).toHaveCount(1);
  const recent = page.getByRole("button", { name: /^Add (eggplant|bell pepper|celery|brie)$/ });
  await expect(recent.first()).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("You’re offline. Connect to change this.")).toBeVisible();
  await expect(foodBox(page)).toBeDisabled();
  await expect(addButton(page)).toBeDisabled();
  await expect(removeChip(page, "zucchini")).toBeDisabled();
  for (const b of await recent.all()) await expect(b).toBeDisabled();
  for (const b of await dinners(page).getByRole("button", { name: /^Add / }).all()) await expect(b).toBeDisabled();
  await context.setOffline(false);
  await expect(foodBox(page)).toBeEnabled();
});

// ---------------------------------------------------------------------------------------------------------------
// The reviews' cases beyond the brief (progress.md)

test("a staple and a frozen food also sold fresh are never covered; a pantry food named word for word is", async ({ page }) => {
  const email = await createHousehold(page, "useup-staples");
  const bake: Meal = {
    id: "useup-bake", name: "Green bake", baseServings: 4, vegSwap: null, everyoneVegetarian: false, isFavorite: true,
    ingredients: [
      { canonical: "milk", amount: 1, unit: "cup", role: "dairy" },
      { canonical: "olive oil", amount: 2, unit: "tbsp", role: "pantry" },
      { canonical: "spinach", amount: 10, unit: "oz", role: "frozen" },
      { canonical: "zucchini", amount: 2, unit: "each", role: "produce" },
    ],
  };
  await seedFavorites(email, [{ meal: bake }]);
  const { sb, household } = await thisWeek(email);
  await saveStaple(sb, household.id, { canonical: "milk", amount: 1, unit: "gallon", role: "dairy", active: true });
  await addFavoriteToDay(page, { day: "sun", name: bake.name });
  await seedFoods(email, ["milk", "olive oil", "spinach", "zucchini"]);

  await openList(page);
  await openSkipped(page);
  await expect(skippedRow(page, "Zucchini")).toContainText("· using it up");
  // "Olive oil" can only be the bottle in the cupboard; "spinach" is most likely the fresh kind, so the bag is still bought.
  await expect(skippedRow(page, "Olive oil")).toContainText("· using it up");
  for (const name of ["Milk", "Spinach"]) {
    await expect(listRow(page, name)).toBeVisible();
    await expect(skippedRow(page, name)).toHaveCount(0);
    await expect(listRow(page, name)).not.toContainText("using it up");
  }
});

test("toasts: Check off all, then I need it: the newest toast wins", async ({ page }, testInfo) => {
  const email = await createHousehold(page, "useup-toasts");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  await seedFoods(email, ["zucchini"]);
  await openList(page);
  await openSkipped(page);
  await expect(skippedRow(page, "Zucchini")).toContainText("· using it up");

  await page.getByRole("button", { name: /^Check off all \(\d+\)$/ }).click();
  const undo = page.getByTestId("check-all-undo");
  await expect(undo).toBeVisible();
  await needIt(page, "Zucchini");
  await expect(backToast(page)).toHaveText("Zucchini is back on the list and off Use it up.");
  await expect(listRow(page, "Zucchini").getByTestId("row-total")).toHaveText(/\$/);
  // The two toasts sit in the same place: the use-up toast replaces Undo, so nothing is painted over it.
  await expect(undo).toHaveCount(0);
  await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}/use-up-toasts.png` });
});

test("a food with a double quote and brackets can be taken off, and stays off", async ({ page }) => {
  await createHousehold(page, "useup-quote");
  await openUseUp(page);
  await addFood(page, '6" tortillas (soft)');
  await addFood(page, '"crusty" bread');
  await expect(chips(page)).toHaveCount(2);
  await removeChip(page, '6" tortillas (soft)').click();
  await removeChip(page, '"crusty" bread').click();
  await expect(chips(page)).toHaveCount(0);
  await expect(page.getByText("That didn’t save. Try again.")).toHaveCount(0);
  // Gone from the database too, not only from the screen.
  await page.reload();
  // The empty sentence shows only once this week's foods have loaded, so the count below is not read too early.
  await expect(page.getByText("Add what won’t last, and we’ll find dinners that use it.")).toBeVisible();
  await expect(chips(page)).toHaveCount(0);
});

test("opened offline: the foods come from the list's copy, read-only, with no dinners", async ({ page, context }) => {
  const email = await createHousehold(page, "useup-cold");
  await seedFavorites(email, [{ meal: ratatouille }]);
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  await seedFoods(email, ["zucchini", "brie"]);
  // The list keeps this week's copy on the phone, foods included.
  await openList(page);
  await openSkipped(page);
  await expect(skippedRow(page, "Brie")).toContainText("· using it up");

  // Without the service worker the page itself can't open offline (it is server-rendered); what the phone can show
  // is a page that loaded and lost the signal before the week came back.
  await page.route("**/rest/v1/**", (route) => route.abort("internetdisconnected"));
  await page.goto("/week/use-up", { waitUntil: "load" });
  await context.setOffline(true);
  await expect(chips(page)).toHaveCount(2, { timeout: 15_000 });
  await expect(chip(page, "zucchini")).toBeVisible();
  await expect(chip(page, "brie")).toBeVisible();
  await expect(page.getByText("You’re offline. Connect to change this.")).toBeVisible();
  await expect(foodBox(page)).toBeDisabled();
  await expect(addButton(page)).toBeDisabled();
  await expect(removeChip(page, "zucchini")).toBeDisabled();
  await expect(removeChip(page, "brie")).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Dinners that use them" })).toHaveCount(0);
  await expect(dinners(page)).toHaveCount(0);
  await expect(searchLink(page)).toHaveCount(0);
  await expect(page.getByText("From your recent lists")).toHaveCount(0);
  await page.unroute("**/rest/v1/**");
  await context.setOffline(false);
});

/** On a failed run only: the cache names and the cached URLs (the static files and pages) attach to the report. */
async function attachCaches(page: Page) {
  try {
    const found = await page.evaluate(async () => {
      const names = await caches.keys();
      const urls: Record<string, string[]> = {};
      for (const n of names) urls[n] = (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname);
      return { names, urls };
    });
    await test.info().attach("worker-caches.json", { body: JSON.stringify(found, null, 2), contentType: "application/json" });
  } catch (err) {
    await test.info().attach("worker-caches.json", { body: `unavailable: ${String(err)}`, contentType: "text/plain" });
  }
}

test.describe("with the service worker", () => {
  test.use({ serviceWorkers: "allow" });

  test("opened offline from the Home Screen: Use it up can't open, and the saved list shows the foods being used up", async ({ page, context }) => {
    try {
      const email = await createHousehold(page, "useup-sw");
      await waitForWorkerReady(page);
      await seedFavorites(email, [{ meal: ratatouille }]);
      await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
      await seedFoods(email, ["zucchini"]);
      await openList(page);
      await expect(page.locator('[data-offline-ready="on"]')).toBeAttached({ timeout: 15_000 });
      await openSkipped(page);
      await expect(skippedRow(page, "Zucchini")).toContainText("· using it up");

      await context.setOffline(true);
      await page.goto("/week/use-up");
      // As list.spec's cold start: the saved list, by its rows (the offline strip can lag the redirect on WebKit).
      await expect(page).toHaveURL(/\/list$/);
      await expect(page.getByRole("heading", { name: "Shopping list" })).toBeVisible();
      await openSkipped(page);
      await expect(skippedRow(page, "Zucchini")).toContainText("· using it up");
    } catch (e) {
      // Diagnostic only, on failure: what the worker's cache held when the list could not open.
      await attachCaches(page);
      throw e;
    }
    await context.setOffline(false);
  });
});

for (const look of ["light", "dark"] as const) {
  test(`Use it up at 360 px (${look}): big enough controls, nothing sideways, screenshots`, async ({ page }, testInfo) => {
    test.slow();
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    await setLook(page, look);
    await page.setViewportSize({ width: 360, height: 780 });
    const email = await createHousehold(page, "useup-360", withAllergy("Daughter", 4, ["brie"]));
    // Straight in the database: Favorites' own + would ask about the brie first.
    const ids = await seedFavorites(email, [{ meal: ratatouille }]);
    const { sb, week } = await thisWeek(email);
    await setWeekMeal(sb, week.id, "sun", "dinner", ids[ratatouille.name]);
    const long = "extra large overripe garden zucchini bag";
    expect(long).toHaveLength(40);
    await seedFoods(email, ["zucchini", long]);
    await openUseUp(page);
    await expect(dinners(page)).toHaveCount(1);
    const recent = page.getByRole("button", { name: /^Add (eggplant|bell pepper|celery|brie)$/ }).first();
    await expect(recent).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const box = await chip(page, long).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    await expectBig([addButton(page), removeChip(page, long), recent, plus(page, "Ratatouille with brie")]);
    await page.screenshot({ path: `${shots}/use-up-${look}.png`, fullPage: true });

    await plus(page, "Ratatouille with brie").click();
    await expect(warning(page)).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expectBig([warning(page).getByRole("button", { name: "Pick a different dinner" }), warning(page).getByRole("button", { name: "Add anyway" })]);
    await page.screenshot({ path: `${shots}/use-up-warning-${look}.png` });
    expect(await dinnerDays(email)).toEqual(["sun"]);
  });
}
