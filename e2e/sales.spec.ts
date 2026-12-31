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
import { nightOf } from "./helpers/week";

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

const onSale = (page: Page) => page.getByRole("region", { name: "On sale at Fred Meyer" });
const saleDinners = (page: Page) => onSale(page).getByTestId("sale-dinner");
const saleDinner = (page: Page, name: string) => saleDinners(page).filter({ hasText: name });
const warning = (page: Page) => page.getByRole("dialog", { name: "Allergy" });
const plus = (page: Page, name: string) => saleDinner(page, name).getByRole("button", { name: new RegExp(`^Add ${name} to `) });
const dayRow = (page: Page, day: Day) => nightOf(page, day);

/** Records every request to a route that costs money. */
function watchPaid(page: Page): string[] {
  const paid: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (PAID.some((p) => u.includes(p))) paid.push(u);
  });
  return paid;
}

async function openAdd(page: Page, day: Day = "sat") {
  await page.goto(`/week/add?day=${day}&slot=dinner`);
  await expect(page.getByRole("heading", { name: "From your recipes" })).toBeVisible();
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

test("no store, or one nobody has checked yet: Add a dinner has no sales", async ({ page }) => {
  const email = await createHousehold(page, "sales-nostore");
  await seedFavorites(email, [{ meal: jambalaya }]);
  await openAdd(page);
  await expect(page.getByTestId("liked-dinner")).toHaveCount(1);
  await expect(page.getByText(/On sale at/)).toHaveCount(0);
  await chooseSaleStore(email, { id: "70199999", name: "Fred Meyer - Test" });
  await openAdd(page);
  await expect(page.getByTestId("liked-dinner")).toHaveCount(1);
  await expect(page.getByText(/On sale at/)).toHaveCount(0);
});

test("the check, then Add a dinner: the family's dinners on sale, nothing paid, and one tap adds it", async ({ page, request }) => {
  await pinToday(page, "sun");
  const email = await setup(page, request, "sales-add");
  const paid = watchPaid(page);
  await openAdd(page);
  await expect(saleDinners(page)).toHaveCount(1);
  await expect(saleDinner(page, "Chicken sausage jambalaya")).toContainText("On sale: chicken thighs, bell peppers");
  await page.waitForTimeout(2000);
  expect(paid).toEqual([]);

  await plus(page, "Chicken sausage jambalaya").click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(dayRow(page, "sat")).toContainText("Chicken sausage jambalaya");
  expect(await dinnerDays(email)).toEqual(["sat"]);
  // The old address still opens something.
  await page.goto("/week/sales");
  await expect(page).toHaveURL(/\/week$/);
});

test("allergies: a dinner on sale carries the flag, adding asks first, and nothing says safe", async ({ page, request }) => {
  await pinToday(page, "sun");
  const email = await setup(page, request, "sales-allergy", withAllergy("Daughter", 4, ["bell pepper"]));
  await openAdd(page);
  await expect(saleDinner(page, "Chicken sausage jambalaya").getByTestId("result-flag")).toContainText("Daughter (4)");
  await plus(page, "Chicken sausage jambalaya").click();
  await expect(warning(page).getByTestId("allergy-box")).toContainText("Daughter (4)");
  await warning(page).getByRole("button", { name: "Pick a different dinner" }).click();
  await expect(warning(page)).toHaveCount(0);
  expect(await dinnerDays(email)).toEqual([]);
  await plus(page, "Chicken sausage jambalaya").click();
  await warning(page).getByRole("button", { name: "Add anyway" }).click();
  await expect(page).toHaveURL(/\/week$/);
  expect(await dinnerDays(email)).toEqual(["sat"]);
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
  await seedFavorites(otherEmail, [{ meal: jambalaya }]);
  await openAdd(other);
  await expect(other.getByTestId("liked-dinner")).toHaveCount(1);
  await expect(onSale(other)).toHaveCount(0);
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
    await openAdd(page);
    await expect(saleDinners(page).first()).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expectBig([plus(page, "Chicken sausage jambalaya")]);
    await page.screenshot({ path: `${shots}/sales-${look}.png`, fullPage: true });
  }
});
