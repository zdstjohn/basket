import { expect, test, type Page } from "@playwright/test";
import { audit } from "./helpers/audit";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { readWeekBudget } from "./helpers/flows-a";
import { chooseStore } from "./helpers/fred-meyer";
import { skipKids } from "./helpers/plan";
import { createHousehold } from "./helpers/household";
import { getMyHousehold } from "../lib/db/queries/household";
import { findWeek, getOrCreateWeek, listWeekMeals, setWeekMeal } from "../lib/db/queries/weeks";
import { weekStartFor } from "../lib/domain/weeks";
import { falafel, PLAN_MEALS, soup } from "../lib/fixtures/plan";
import { addDays, formatWeekRange } from "../lib/week/format";

// Page mocks are skipped by a worker-controlled page on WebKit; keep parity with the other week specs.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page, { wide: /wide\.jpg/ });
  await pinToday(page, "wed");
});

const thisStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");
const nextStart = () => addDays(thisStart(), 7);
const weeks = (page: Page) => page.getByTestId("week-switch");
const toWeek = (page: Page, name: "This week" | "Next week") => weeks(page).getByRole("link", { name }).click();
const onNext = () => new RegExp(`[?&]week=${nextStart()}`);
const dayRow = (page: Page, day: string) => page.getByTestId(`day-row-${day}`);

/** Adds chicken tacos to a night from the week on screen. */
async function addTacos(page: Page, day: "thu", button: string): Promise<void> {
  await dayRow(page, day).getByRole("link", { name: /Add a dinner/ }).click();
  await page.getByLabel("What’s for dinner?").fill("tacos");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: "Chicken tacos · Allrecipes" }).click();
  await page.getByRole("button", { name: button }).click();
}

/** The dinners on a week, straight from the database: "thu:Chicken tacos". */
async function dinnersOn(email: string, weekStart: string): Promise<string[]> {
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await findWeek(sb, household.id, weekStart);
  return week ? (await listWeekMeals(sb, week.id)).map((r) => r.day).sort() : [];
}

test("next week is planned and shopped on its own, and on Sunday it is this week with its ticks", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "next-week");
  await toWeek(page, "Next week");
  await expect(page).toHaveURL(onNext());
  await expect(page.getByRole("heading", { name: "Next week", exact: true })).toBeVisible();
  await expect(page.getByTestId("week-range")).toHaveText(formatWeekRange(nextStart()));
  await expect(page.getByTestId("tonight-name")).toHaveText("Next week is open");
  await expect(page.getByRole("link", { name: "Plan next week" })).toBeVisible();

  await addTacos(page, "thu", "Add to next Thursday");
  await expect(page).toHaveURL(onNext());
  await expect(page.getByTestId("first-up")).toContainText("First up on Thursday");
  await expect(dayRow(page, "thu")).toContainText("Chicken tacos");
  await expect.poll(async () => (await readWeekBudget(page)).text).toContain("for next week");
  await expect.poll(async () => (await readWeekBudget(page)).totalCents).toBeGreaterThan(0);

  // This week has none of it: not the dinner, not the money.
  await toWeek(page, "This week");
  await expect(page).toHaveURL(/\/week$/);
  await expect(dayRow(page, "thu")).toContainText("Add a dinner");
  await expect.poll(async () => (await readWeekBudget(page)).totalCents).toBe(0);
  expect(await dinnersOn(email, thisStart())).toEqual([]);
  expect(await dinnersOn(email, nextStart())).toEqual(["thu"]);

  // Its list is its own too.
  await toWeek(page, "Next week");
  await page.getByRole("link", { name: "Build shopping list" }).click();
  await expect(page).toHaveURL(new RegExp(`/list\\?week=${nextStart()}`));
  await page.getByRole("checkbox", { name: "Got Black beans" }).check();
  await expect(page.getByTestId("list-bar")).toContainText("for next week");
  await toWeek(page, "This week");
  await expect(page.getByText("Your list is clear.")).toBeVisible();
  await toWeek(page, "Next week");
  await expect(page.getByRole("checkbox", { name: "Got Black beans" })).toBeChecked();

  // Sunday: the same week, with no address to remember.
  await page.clock.setFixedTime(noonLosAngeles(nextStart()));
  await page.goto("/week");
  await expect(page.getByTestId("week-range")).toHaveText(formatWeekRange(nextStart()));
  await expect(dayRow(page, "thu")).toContainText("Chicken tacos");
  await page.goto("/list");
  await expect(page.getByRole("checkbox", { name: "Got Black beans" })).toBeChecked();
  // An address kept open over the weekend shows the same week, no longer called next week.
  await page.goto(`/week?week=${nextStart()}`);
  await expect(page.getByRole("heading", { name: "This week", exact: true })).toBeVisible();
  await expect(dayRow(page, "thu")).toContainText("Chicken tacos");
});

test("Plan my week fills next week, and its Undo shows only there", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "next-plan");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await page.goto(`/week?week=${nextStart()}`);
  await page.getByRole("link", { name: "Plan next week" }).click();
  await expect(page.getByText("Question 1 of 5, for next week")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What do you have?" })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // Wednesday today, and still all seven nights to ask about.
  await expect(page.locator('[data-testid^="plan-ask-"]')).toHaveCount(7);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await skipKids(page);
  await page.getByRole("radiogroup", { name: "How many new recipes?" }).getByRole("radio", { name: "None" }).click();
  await page.getByRole("button", { name: "Plan my week", exact: true }).click();
  await expect(page).toHaveURL(onNext());
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page).toHaveURL(new RegExp(`/week\\?week=${nextStart()}`));
  await expect(page.getByTestId("plan-added")).toBeVisible();
  const planned = await dinnersOn(email, nextStart());
  expect(planned.length).toBeGreaterThan(3);

  await toWeek(page, "This week");
  await expect(dayRow(page, "thu")).toContainText("Add a dinner");
  await expect(page.getByTestId("plan-added")).toHaveCount(0);
  await toWeek(page, "Next week");
  await page.getByTestId("plan-added").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("tonight-name")).toHaveText("Next week is open");
  expect(await dinnersOn(email, nextStart())).toEqual([]);
  expect(await dinnersOn(email, thisStart())).toEqual([]);
});

// The turn takes the line over the dinner's name apart and puts it back, which only works on one piece of text: in pieces,
// the line kept the old day or the page broke when the dinners changed under it.
test("after turning to next week, its first dinner coming off moves the line on to the next one", async ({ page }) => {
  const email = await createHousehold(page, "next-lead");
  const ids = await seedFavorites(email, [{ meal: falafel }, { meal: soup }]);
  const sb = await clientFor(email);
  const week = await getOrCreateWeek(sb, (await getMyHousehold(sb))!.id, nextStart());
  await setWeekMeal(sb, week.id, "mon", "dinner", ids[falafel.name]);
  await setWeekMeal(sb, week.id, "wed", "dinner", ids[soup.name]);
  await page.goto("/week");
  await toWeek(page, "Next week");
  const line = page.getByTestId("tonight-line");
  await expect(line).toHaveText("First up on Monday");
  const takeOff = async (day: string) => {
    const { error } = await sb.from("week_meals").delete().eq("week_id", week.id).eq("day", day);
    if (error) throw new Error(error.message);
  };
  await takeOff("mon");
  await expect(line).toHaveText("First up on Wednesday, 40 minutes");
  await takeOff("wed");
  await expect(page.getByTestId("tonight-name")).toHaveText("Next week is open");
});

test("Repeat this week copies its dinners to next week, with Undo", async ({ page }) => {
  const email = await createHousehold(page, "next-repeat");
  const ids = await seedFavorites(email, [{ meal: soup }, { meal: falafel }]);
  await planMeal(email, ids[soup.name], "mon");
  await planMeal(email, ids[falafel.name], "fri");
  await page.goto(`/week?week=${nextStart()}`);
  await page.getByRole("button", { name: "Repeat this week" }).last().click();
  await expect(page.getByText("Copy this week’s dinners into next week’s open nights?")).toBeVisible();
  await page.getByRole("button", { name: "Copy dinners" }).click();
  await expect(page.getByText("Added 2 dinners from this week")).toBeVisible();
  // Monday has gone by this week, but not next week.
  await expect(dayRow(page, "mon")).toContainText(soup.name);
  expect(await dinnersOn(email, nextStart())).toEqual(["fri", "mon"]);
  await page.getByTestId("repeat-undo").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("tonight-name")).toHaveText("Next week is open");
});

test("the Fred Meyer cart is next week's: connecting comes back to it, and this week's cart stays unsent", async ({ page }) => {
  test.slow();
  await createHousehold(page, "next-cart");
  await chooseStore(page);
  await page.goto(`/week?week=${nextStart()}`);
  await addTacos(page, "thu", "Add to next Thursday");
  await expect(page).toHaveURL(onNext());
  await page.getByRole("link", { name: "Build shopping list" }).click();
  await page.getByRole("link", { name: "Review and send to Fred Meyer" }).click();
  await expect(page.getByTestId("review-week")).toHaveText(`Next week, ${formatWeekRange(nextStart())}`);
  await page.getByRole("link", { name: "Connect Fred Meyer" }).click();
  await expect(page).toHaveURL(new RegExp(`/list/review\\?week=${nextStart()}$`));
  await expect(page.getByTestId("review-week")).toContainText("Next week");
  await page.getByRole("button", { name: /^Add \d+ items? to my Fred Meyer cart$/ }).click();
  await expect(page.getByTestId("review-bar")).toContainText(/cart/i);
  await expect(page.getByRole("button", { name: "Nothing new to send" })).toBeVisible();

  await page.getByRole("link", { name: "Back to list" }).click();
  await expect(page).toHaveURL(new RegExp(`/list\\?week=${nextStart()}`));
  await page.goto("/list/review");
  await expect(page.getByTestId("review-week")).toHaveText(`This week, ${formatWeekRange(thisStart())}`);
  await expect(page.getByText("Nothing to buy at Fred Meyer this week.")).toBeVisible();
});

test("both weeks fit every screen, light and dark", async ({ page }, testInfo) => {
  test.slow();
  const email = await createHousehold(page, "next-look");
  const ids = await seedFavorites(email, [{ meal: soup }, { meal: falafel }]);
  await planMeal(email, ids[soup.name], "wed");
  for (const [width, height, look] of [[360, 800, "light"], [402, 874, "dark"], [402, 874, "light"], [820, 1180, "dark"], [1180, 820, "light"], [1440, 900, "dark"]] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: look });
    for (const path of ["/week", `/week?week=${nextStart()}`, `/list?week=${nextStart()}`]) {
      await page.goto(path);
      await expect(weeks(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      const name = `${path.startsWith("/list") ? "list" : "week"}${path.includes("week=") ? "-next" : ""}`;
      expect(await audit(page), `${name} at ${width}, ${look}`).toEqual([]);
      await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}/next-week/${name}-${width}-${look}.png` });
    }
  }
});
