import { expect, test, type Locator, type Page } from "@playwright/test";
import { createHousehold, joinAsPartner } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { setLook } from "./helpers/look";
import { addFromSearch } from "./helpers/flows-a";
import { getMyHousehold } from "../lib/db/queries/household";
import { setBusyChoice } from "../lib/db/queries/busy";
import { getOrCreateWeek } from "../lib/db/queries/weeks";
import type { BusyChoice } from "../lib/domain/busy";
import { weekStartFor, type Day } from "../lib/domain/weeks";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other add-meal specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday, so no night these tests use is tonight (no hero, no "How was dinner?").
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");

const dayRow = (page: Page, day: string) => page.getByTestId(`day-row-${day}`);
const busyLine = (page: Page) => page.getByTestId("busy-line");
const banner = (page: Page) => page.getByTestId("busy-banner");
const cards = (page: Page) => page.getByTestId("result-card");
const quickSwitch = (page: Page) => page.getByRole("switch", { name: "Quick dinners only" });
const hiddenLine = (page: Page) => page.getByTestId("quick-hidden");

/** Marks nights straight in the database, as the busy sheet would. */
async function markBusy(email: string, nights: [Day, BusyChoice][]) {
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  for (const [day, choice] of nights) await setBusyChoice(sb, household.id, week.id, day, choice);
  return { sb, household, week };
}

async function searchOn(page: Page, day: Day, query: string) {
  await page.goto(`/week/add?day=${day}&slot=dinner`);
  await page.getByLabel(/What.s for dinner\?/).fill(query);
  await page.getByRole("button", { name: "Search" }).click();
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

/** No alert, notice or warning with words in it (Next's route announcer, which reads out the page title, aside). */
async function expectNoMessage(page: Page) {
  await expect(page.locator(':not(next-route-announcer) > [role="alert"]').filter({ hasText: /\S/ })).toHaveCount(0);
  await expect(page.getByTestId("week-notice")).toHaveCount(0);
}

async function expectNoSidewaysScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

test("mark busy nights on the week: every Tuesday and this Thursday", async ({ page }) => {
  const email = await createHousehold(page);
  await expect(busyLine(page)).toContainText("No busy nights this week");
  await busyLine(page).getByRole("button", { name: "Mark busy nights" }).click();
  const sheet = page.getByRole("dialog", { name: "Busy nights" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radiogroup", { name: "Tuesday" }).getByRole("radio", { name: "Every week" }).click();
  await expect(sheet.getByRole("radiogroup", { name: "Tuesday" }).getByRole("radio", { name: "Every week" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await sheet.getByRole("radiogroup", { name: "Thursday" }).getByRole("radio", { name: "This week" }).click();
  await expect(sheet).toContainText("Every Tuesday, and this Thursday.");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();

  const check = async () => {
    await expect(busyLine(page)).toContainText("Busy nights: Tue and Thu");
    for (const d of ["tue", "thu"]) {
      await expect(dayRow(page, d)).toContainText("Busy");
      await expect(dayRow(page, d)).toContainText("Add a quick dinner");
    }
    await expect(dayRow(page, "wed")).not.toContainText("Busy");
    await expect(dayRow(page, "wed")).not.toContainText("Add a quick dinner");
  };
  await check();
  await page.reload();
  await check();

  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  const { data: h } = await sb.from("households").select("busy_days").eq("id", household.id).single();
  const { data: w } = await sb.from("weeks").select("busy_days").eq("id", week.id).single();
  expect(h?.busy_days).toEqual(["tue"]);
  expect(w?.busy_days).toEqual(["thu"]);
});

test("adding on a busy night shows quick dinners first, and Show all brings back the rest without a new search", async ({ page }) => {
  const email = await createHousehold(page);
  await markBusy(email, [["thu", "week"]]);
  let searches = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/recipes/search")) searches++;
  });

  await page.goto("/week/add?day=thu&slot=dinner");
  await expect(banner(page)).toContainText("Thursday is a busy night");
  await expect(banner(page)).toContainText("Showing quick dinners only.");
  await expect(quickSwitch(page)).toBeChecked();
  await page.getByLabel(/What.s for dinner\?/).fill("chili");
  await page.getByRole("button", { name: "Search" }).click();

  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByTestId("result-title")).toHaveText(["Weeknight bean chili", "Slow-cooker three-bean chili", "Make-ahead chili bake"]);
  await expect(cards(page).filter({ hasText: "Slow-cooker" }).getByTestId("result-quick")).toHaveText("Slow cooker");
  await expect(cards(page).filter({ hasText: "Make-ahead" }).getByTestId("result-quick")).toHaveText("Make ahead");
  await expect(cards(page).filter({ hasText: "Slow-cooker" })).toHaveAccessibleName(/, Slow cooker/);
  await expect(hiddenLine(page)).toContainText("2 more take longer, or don’t say how long.");

  await hiddenLine(page).getByRole("button", { name: "Show all 5" }).click();
  await expect(cards(page)).toHaveCount(5);
  await expect(quickSwitch(page)).not.toBeChecked();
  await expect(banner(page)).toContainText("Showing every dinner.");
  await expect(hiddenLine(page)).toHaveCount(0);
  expect(searches).toBe(1);

  await quickSwitch(page).check();
  await expect(cards(page)).toHaveCount(3);
  expect(searches).toBe(1);

  // Paste ignores the switch, so it has no banner; it comes back with Search.
  await page.getByRole("tab", { name: "Paste" }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.getByRole("tab", { name: "Search" }).click();
  await expect(banner(page)).toContainText("Showing quick dinners only.");
});

test("a busy-night search with nothing quick says so, and Show all shows the cards", async ({ page }) => {
  const email = await createHousehold(page);
  await markBusy(email, [["thu", "week"]]);
  await searchOn(page, "thu", "lasagna");
  // One result, and it takes 75 minutes.
  await expect(hiddenLine(page)).toContainText("This one isn’t quick, or doesn’t say how long it takes.");
  await expect(hiddenLine(page)).not.toContainText("None of these");
  await expect(cards(page)).toHaveCount(0);
  await hiddenLine(page).getByRole("button", { name: "Show all 1" }).click();
  await expect(cards(page)).toHaveCount(1);
});

test("favorites on a busy night: only the quick one, and the Favorites screen shows both", async ({ page }) => {
  const email = await createHousehold(page);
  await addFromSearch(page, { day: "mon", query: "chili", pick: "Weeknight bean chili · Budget Bytes" });
  await addFromSearch(page, { day: "wed", query: "chili", pick: "Sunday chili · Budget Bytes" });
  await markBusy(email, [["thu", "week"]]);

  await page.goto("/week/add?day=thu&slot=dinner");
  await page.getByRole("tab", { name: "Favorites" }).click();
  await expect(page.getByTestId("favorite-row")).toHaveCount(1);
  await expect(page.getByTestId("favorite-row")).toContainText("Weeknight bean chili");
  await expect(hiddenLine(page)).toContainText("1 of your 2 favorites are quick.");
  await hiddenLine(page).getByRole("button", { name: "Show all 2" }).click();
  await expect(page.getByTestId("favorite-row")).toHaveCount(2);

  await page.goto("/favorites");
  await expect(page.getByTestId("favorite-row")).toHaveCount(2);
  await expect(hiddenLine(page)).toHaveCount(0);
});

test("a night that is not busy has no banner and shows every result", async ({ page }) => {
  const email = await createHousehold(page);
  await markBusy(email, [["thu", "week"]]);
  await searchOn(page, "wed", "chili");
  await expect(cards(page)).toHaveCount(5);
  await expect(banner(page)).toHaveCount(0);
});

test("a slow dinner on a busy night is added without a word, and the week shows its time", async ({ page }) => {
  const email = await createHousehold(page);
  await markBusy(email, [["thu", "week"]]);
  await searchOn(page, "thu", "chili");
  await expect(cards(page)).toHaveCount(3);
  await quickSwitch(page).uncheck();
  await page.getByRole("button", { name: "Sunday chili · Budget Bytes" }).click();
  const add = page.getByRole("button", { name: "Add to Thursday" });
  await expect(add).toBeVisible();
  await expectNoMessage(page);
  await add.click();
  await expect(page).toHaveURL(/\/week$/);
  await expectNoMessage(page);
  await expect(dayRow(page, "thu")).toContainText("Busy");
  await expect(dayRow(page, "thu")).toContainText("1 hr 30 min");
});

test("leftovers meet busy nights: the picker marks Tuesday and chooses it", async ({ page }) => {
  const email = await createHousehold(page);
  await markBusy(email, [["tue", "every"]]);
  await addFromSearch(page, { day: "mon", query: "chili", pick: "Weeknight bean chili · Budget Bytes" });
  await dayRow(page, "mon").getByRole("button").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByTestId("cook-double").getByRole("button", { name: "Cook double" }).click();
  const picker = page.getByTestId("night-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator("label", { hasText: "Tuesday" })).toContainText("The next night · busy night");
  await expect(picker.getByRole("radio", { name: /^Tuesday/ })).toBeChecked();
});

test("a night marked busy on one phone shows on the other without a reload", async ({ page, browser }) => {
  const email = await createHousehold(page);
  await markBusy(email, [
    ["tue", "every"],
    ["thu", "week"],
  ]);
  const { context, page: b } = await joinAsPartner(page, browser);
  await page.goto("/week");
  await expect(page.locator('[data-live="on"]')).toBeAttached();
  await expect(b.locator('[data-live="on"]')).toBeAttached();
  await expect(busyLine(b)).toContainText("Busy nights: Tue and Thu");

  await busyLine(page).getByRole("button", { name: "Change busy nights", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Busy nights" });
  await sheet.getByRole("radiogroup", { name: "Friday" }).getByRole("radio", { name: "This week" }).click();
  await expect(sheet).toContainText("Every Tuesday, and this Thursday and Friday.");
  await expect(busyLine(b)).toContainText("Busy nights: Tue, Thu and Fri", { timeout: 5000 });
  await context.close();
});

for (const look of ["light", "dark"] as const) {
  test(`busy-night controls are big enough and nothing scrolls sideways at 360 px (${look})`, async ({ page }, testInfo) => {
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    await setLook(page, look);
    await page.setViewportSize({ width: 360, height: 780 });
    const email = await createHousehold(page);
    await markBusy(email, [["thu", "week"]]);

    await page.goto("/week");
    const change = busyLine(page).getByRole("button", { name: "Change" });
    await expectBig([change]);
    await change.click();
    const sheet = page.getByRole("dialog", { name: "Busy nights" });
    await expect(sheet).toBeVisible();
    await expectBig(await sheet.getByRole("radio").all());
    await expectNoSidewaysScroll(page);
    await sheet.getByRole("button", { name: "Done" }).click();

    await searchOn(page, "thu", "chili");
    await expect(cards(page)).toHaveCount(3);
    await expectBig([quickSwitch(page), hiddenLine(page).getByRole("button", { name: "Show all 5" })]);
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: `${shots}/busy-add-${look}.png`, fullPage: true });
  });
}
