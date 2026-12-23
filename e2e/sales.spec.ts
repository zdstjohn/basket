import { expect, test, type Locator, type Page } from "@playwright/test";
import { answerPlan } from "./helpers/plan";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedFavorites } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { setLook } from "./helpers/look";
import { PAID, runBasketCheck, SALE_STORE, useStore as chooseSaleStore } from "./helpers/sales";
import { getMyHousehold } from "../lib/db/queries/household";
import { getOrCreateWeek, listWeekMeals } from "../lib/db/queries/weeks";
import { weekStartFor, type Day } from "../lib/domain/weeks";
import { falafel, jambalaya, pilaf } from "../lib/fixtures/plan";

// Cook from the sales end to end: the week line, the screen, the sheet, the warning, search cards and Plan my week.
// Only the fake sale store (Tacoma-Sprague) is ever checked, and every test makes its own household(s). "Nothing really
// on sale", "not current" and "offline" are unit-only (Tasks 6 and 8): the fake has one sale store.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, testInfo) => {
  // android-small runs only the 360 px check.
  test.skip(testInfo.project.name === "android-small" && !testInfo.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
});

const SAFE_WORDS = /safe|nut-free|free of|no allergens/i;
const STEVENS = { id: "70100390", name: "Fred Meyer - Tacoma-Stevens" };
const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");

const salesLine = (page: Page) => page.getByTestId("sales-line");
const saleDinners = (page: Page) => page.getByTestId("sale-dinner");
const saleDinner = (page: Page, name: string) => saleDinners(page).filter({ hasText: name });
const saleRows = (page: Page) => page.getByTestId("sale-row");
const saleRow = (page: Page, food: string) => saleRows(page).filter({ has: page.getByText(food, { exact: true }) });
const sheet = (page: Page) => page.getByRole("dialog", { name: "On sale" });
const warning = (page: Page) => page.getByRole("dialog", { name: "Allergy" });
const plus = (page: Page, name: string) => saleDinner(page, name).getByRole("button", { name: new RegExp(`^Add ${name} to `) });
const dayRow = (page: Page, day: Day) => page.getByTestId(`day-row-${day}`);

/** Records every request to a route that costs money. */
function watchPaid(page: Page): string[] {
  const paid: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (PAID.some((p) => u.includes(p))) paid.push(u);
  });
  return paid;
}

async function openSales(page: Page) {
  await page.goto("/week/sales");
  await expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible();
}

/** Favorites jambalaya and pilaf, the sale store, one real check. */
async function setup(page: Page, request: Parameters<typeof runBasketCheck>[0], label: string, people: PersonInput[] = FAMILY, extra: typeof jambalaya[] = []) {
  const email = await createHousehold(page, label, people);
  await seedFavorites(email, [jambalaya, pilaf, ...extra].map((meal) => ({ meal })));
  await chooseSaleStore(email, SALE_STORE);
  expect(await runBasketCheck(request)).toEqual({ stopped: "none_due" });
  return email;
}

async function dinnerDays(email: string): Promise<Day[]> {
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  return (await listWeekMeals(sb, week.id)).filter((r) => r.slot === "dinner").map((r) => r.day as Day);
}

const withAllergy = (name: string, age: number, allergies: string[]): PersonInput[] =>
  FAMILY.map((p) => (p.name === name && p.age === age ? { ...p, allergies } : p));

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
    expect(Math.round(box!.width * 100) / 100).toBeGreaterThanOrEqual(44);
    expect(Math.round(box!.height * 100) / 100).toBeGreaterThanOrEqual(44);
  }
}

test("no store: the screen says to pick one, and This week has no sales line", async ({ page }) => {
  await createHousehold(page, "sales-nostore");
  await openSales(page);
  await expect(page.getByText("Pick your store first.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Household" })).toHaveAttribute("href", "/household#stores");
  await page.goto("/week");
  await expect(dayRow(page, "sun")).toBeVisible();
  await expect(salesLine(page)).toHaveCount(0);
});

test("a store nobody has checked yet: no prices yet, and no sales line", async ({ page }) => {
  const email = await createHousehold(page, "sales-noprices");
  await chooseSaleStore(email, { id: "70199999", name: "Fred Meyer - Test" });
  await openSales(page);
  await expect(page.getByText("No prices for your store yet.")).toBeVisible();
  await page.goto("/week");
  await expect(dayRow(page, "sun")).toBeVisible();
  await expect(salesLine(page)).toHaveCount(0);
});

test("the check, the week line and the screen: tiles with the saving, rows with the prices, nothing paid", async ({ page, request }) => {
  await setup(page, request, "sales-screen");

  await page.goto("/week");
  await expect(salesLine(page)).toHaveText(/^On sale at Fred Meyer: /);
  await expect(salesLine(page)).toContainText("chicken thighs");
  // Only headline sales are named, and only the first two: milk (a sale here, third in aisle order) is counted, never
  // named, and penne (5% off, not a sale) is not there at all.
  await expect(salesLine(page)).not.toContainText(/milk/i);
  await expect(salesLine(page)).not.toContainText(/penne|pasta/i);
  await salesLine(page).getByRole("link", { name: "See what’s on sale" }).click();
  await expect(page).toHaveURL(/\/week\/sales$/);

  const paid = watchPaid(page);
  await openSales(page);
  await expect(page.getByText(/^Fred Meyer · Tacoma-Sprague · prices checked \w+$/)).toBeVisible();
  await expect(page.getByText("We haven’t seen this price at your store before, so it’s compared with the store’s regular price.")).toBeVisible();

  await expect(saleDinners(page).first()).toContainText("Chicken sausage jambalaya");
  await expect(saleDinners(page).first().getByTestId("sale-saves")).toHaveText(/^Saves about (\$\d+|\d+¢) · chicken thighs, bell peppers$/);
  await expect(saleDinners(page).first().getByTestId("sale-note")).toHaveText("Mom: kidney beans instead");
  await expect(saleDinner(page, "Broccolini quinoa pilaf")).toHaveCount(0);

  const thighs = saleRow(page, "Chicken thighs");
  await expect(thighs).toContainText("$2.99 a lb");
  await expect(thighs).toContainText("usually $3.99");
  await expect(saleRow(page, "Bell peppers")).toContainText("$0.79 each");
  await expect(saleRow(page, "Milk")).toBeVisible();
  await expect(saleRows(page).filter({ hasText: "Pasta" })).toHaveCount(0);

  await page.waitForTimeout(2000);
  expect(paid).toEqual([]);
});

test("the sheet: this week beside usually, how we know, the dinners, and a search that costs nothing", async ({ page, request }) => {
  await pinToday(page, "sun");
  await setup(page, request, "sales-sheet");
  const paid = watchPaid(page);
  await openSales(page);

  await saleRow(page, "Chicken thighs").click();
  const s = sheet(page);
  await expect(s).toBeVisible();
  await expect(s.getByText("This week", { exact: true })).toBeVisible();
  await expect(s).toContainText("$2.99");
  await expect(s.getByText("Usually", { exact: true })).toBeVisible();
  await expect(s).toContainText("$3.99");
  await expect(s.getByText("This is the first week we’ve watched this, so for now it’s compared with today’s regular price.")).toBeVisible();
  const row = s.getByTestId("sale-sheet-dinner").filter({ hasText: "Chicken sausage jambalaya" });
  await expect(row).toContainText(/Saves about .* · [\d.]+ lb for your family/);
  await expect(row).toContainText("Mom: kidney beans instead");
  await expect(s.getByText("Opens Sunday’s search with it typed in.")).toBeVisible();

  await s.getByRole("link", { name: "Search recipes with chicken thighs" }).click();
  await expect(page).toHaveURL(/\/week\/add\?day=sun&slot=dinner/);
  await expect(page.getByLabel(/What.s for dinner\?/)).toHaveValue("chicken thighs");
  await page.waitForTimeout(2000);
  expect(paid.filter((u) => u.includes("/api/recipes/search"))).toEqual([]);
});

test("+ adds the dinner to the next open night", async ({ page, request }) => {
  await pinToday(page, "sun");
  const email = await setup(page, request, "sales-add");
  await openSales(page);
  await plus(page, "Chicken sausage jambalaya").click();
  await expect(page.getByTestId("sales-plan")).toHaveText("Added Chicken sausage jambalaya to Sunday.");
  expect(await dinnerDays(email)).toEqual(["sun"]);
  await page.goto("/week");
  await expect(dayRow(page, "sun")).toContainText("Chicken sausage jambalaya");
});

test("allergies: the tile and the sheet carry the flag, + asks first, and nothing says safe", async ({ page, request }) => {
  test.slow();
  await pinToday(page, "sun");
  const email = await setup(page, request, "sales-allergy", withAllergy("Daughter", 4, ["bell pepper"]));
  await openSales(page);

  await expect(saleDinner(page, "Chicken sausage jambalaya").getByTestId("result-flag")).toContainText("Daughter (4)");
  await plus(page, "Chicken sausage jambalaya").click();
  await expect(warning(page)).toBeVisible();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Daughter (4)");
  expect(await dinnerDays(email)).toEqual([]);
  await warning(page).getByRole("button", { name: "Pick a different dinner" }).click();
  await expect(warning(page)).toHaveCount(0);
  expect(await dinnerDays(email)).toEqual([]);

  await plus(page, "Chicken sausage jambalaya").click();
  await expect(warning(page)).toBeVisible();
  await warning(page).getByRole("button", { name: "Add anyway" }).click();
  await expect(page.getByTestId("sales-plan")).toHaveText("Added Chicken sausage jambalaya to Sunday.");
  expect(await dinnerDays(email)).toEqual(["sun"]);

  await saleRow(page, "Chicken thighs").click();
  await expect(sheet(page).getByTestId("sale-sheet-dinner").filter({ hasText: "Chicken sausage jambalaya" }).getByTestId("result-flag")).toContainText("Daughter (4)");
  expect(await page.locator("body").innerText()).not.toMatch(SAFE_WORDS);
});

test("a search card says what is on sale, and only what was really found", async ({ page, request }) => {
  await setup(page, request, "sales-card");
  await page.goto("/week/add?day=thu&slot=dinner");
  await page.getByLabel(/What.s for dinner\?/).fill("tacos");
  await page.getByRole("button", { name: "Search recipes" }).click();
  const card = page.getByTestId("result-card").filter({ has: page.getByTestId("result-title").getByText("Chicken tacos", { exact: true }) });
  await expect(card.getByTestId("result-on-sale")).toHaveText("On sale: chicken thighs");
  await expect(card).not.toContainText(/milk/i);
});

test("Plan my week favours a dinner that uses what is on sale, and says so", async ({ page, request }) => {
  await pinToday(page, "sun");
  await setup(page, request, "sales-plan", FAMILY, [falafel]);
  await page.goto("/week/plan");
  await answerPlan(page);
  const night = page.locator('[data-testid^="plan-night-"]').filter({ hasText: "Chicken sausage jambalaya" });
  await expect(night).toHaveCount(1);
  await expect(night).toContainText(/are on sale/);
});

test("stores stay apart, and the screen at 360 px in both looks", async ({ page, request, browser }) => {
  test.slow();
  await pinToday(page, "sun");
  const email = await setup(page, request, "sales-360");

  // A household at another store sees none of this store's prices, and cannot read another household's.
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: "block" });
  await routeFoodImages(context);
  const other = await context.newPage();
  const otherEmail = await createHousehold(other, "sales-other");
  await chooseSaleStore(otherEmail, STEVENS);
  await openSales(other);
  await expect(other.getByText("No prices for your store yet.")).toBeVisible();
  const otherDb = await clientFor(otherEmail);
  const otherHousehold = (await getMyHousehold(otherDb))!;
  await context.close();
  const sb = await clientFor(email);
  const { error } = await sb.rpc("store_sales", { h: otherHousehold.id });
  expect(error?.message ?? "").toContain("not_member");

  const shots = `e2e/screenshots/${test.info().project.name}`;
  await page.setViewportSize({ width: 360, height: 780 });
  for (const look of ["light", "dark"] as const) {
    await setLook(page, look);
    await page.goto("/week");
    await expect(salesLine(page)).toBeVisible();
    await expectBig([salesLine(page).getByRole("link", { name: "See what’s on sale" })]);

    await openSales(page);
    await expect(saleDinners(page).first()).toBeVisible();
    await expect(saleRows(page).first()).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    for (const row of await saleRows(page).all()) {
      const box = await row.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const price = await row.locator("span.w-28").boundingBox();
      expect(price!.x).toBeGreaterThanOrEqual(0);
      expect(price!.x + price!.width).toBeLessThanOrEqual(360);
    }
    const controls = [plus(page, "Chicken sausage jambalaya")];
    const showAll = page.getByRole("button", { name: /^Show all/ });
    if (await showAll.count()) controls.push(showAll);
    await expectBig(controls);
    await page.screenshot({ path: `${shots}/sales-${look}.png`, fullPage: true });

    await saleRow(page, "Chicken thighs").click();
    await expect(sheet(page)).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expectBig([sheet(page).getByRole("link", { name: "Search recipes with chicken thighs" })]);
    await page.screenshot({ path: `${shots}/sale-sheet-${look}.png` });
  }
});
