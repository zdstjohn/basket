import { expect, test, type Locator, type Page } from "@playwright/test";
import { openHousehold, unfold } from "./helpers/open-household";
import { createHousehold, joinAsPartner, FAMILY, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { addFromSearch, readWeekBudget, seedDinnerOnDay } from "./helpers/flows-a";
import { audit } from "./helpers/audit";
import { setLook } from "./helpers/look";
import { expectBig, gotoList, listAmount, listRow, openBasic, pick, pickChip, seedLunchbox } from "./helpers/basics";
import { getMyHousehold } from "../lib/db/queries/household";
import { getOrCreateWeek } from "../lib/db/queries/weeks";
import { LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from "../lib/domain/basic-picks";
import { weekIndex } from "../lib/domain/basics";
import { weekStartFor } from "../lib/domain/weeks";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other specs.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, testInfo) => {
  // android-small runs only the 360 px check (it is the small phone that check is for).
  test.skip(testInfo.project.name === "android-small" && !testInfo.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
  // Tonight is Sunday, so no weekday this spec uses is tonight.
  await pinToday(page, "sun");
});

const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");
const card = (page: Page) => page.getByTestId("basics-card");
const SONS = "Son’s lunchbox";

/** The editor's body keeps the same side padding as the other sheets: the intro, the days and the first chip are 16 px in from both edges. */
async function expectPadded(page: Page, sheet: Locator) {
  const vw = page.viewportSize()!.width;
  const first = [
    sheet.getByText(/^One main, two sides/),
    sheet.getByRole("group", { name: "Days", exact: true }),
    sheet.getByRole("group", { name: "Mains", exact: true }).getByRole("button").first(),
  ];
  for (const el of first) {
    const box = (await el.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(vw - 16);
  }
}
const WORDS_NEVER = /\bsafe\b|nut-free|allergen-free|free of/i;

/**
 * Son's five days with Turkey sandwich and Cheese quesadilla as mains. Which of the two comes first depends on the week
 * (the rotation carries on from week to week), so the expected amounts are worked out the way the app does.
 */
function mainDays(days: number): { turkey: number; quesadilla: number } {
  const turns = weekIndex(thisWeekStart()) * 5;
  let turkey = 0;
  for (let n = 0; n < days; n++) if ((turns + n) % 2 === 0) turkey++;
  return { turkey, quesadilla: days - turkey };
}

/** Son's lunchbox as the family would set it up: Turkey sandwich and Cheese quesadilla, an Apple, a Granola bar. */
async function setUpSon(page: Page) {
  const sheet = await openBasic(page, SONS);
  await pick(page, "Mains", "Turkey sandwich");
  await pick(page, "Mains", "Cheese quesadilla");
  await pick(page, "Sides", "Apple");
  await pick(page, "Snacks", "Granola bar");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}

test("a new household has no card; Household lists a breakfast row and a lunchbox for each child", async ({ page }) => {
  await createHousehold(page, "basics-new");
  await expect(card(page)).toHaveCount(0);
  await openHousehold(page);
  const section = page.getByTestId("basics-section");
  const rows = section.getByTestId("basics-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: "Weekday breakfasts" })).toContainText("Not set up yet");
  for (const name of [SONS, "Daughter (6)’s lunchbox", "Daughter (4)’s lunchbox"]) {
    await expect(rows.filter({ hasText: name })).toContainText("Not set up yet");
  }
});

test("Son's lunchbox: set up, saved, on the list and on the week", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page, "basics-son");
  await seedDinnerOnDay(email, "sat", { name: "Saturday soup" }); // the week says its budget once a dinner is planned
  await page.goto("/week");
  const before = (await readWeekBudget(page)).totalCents;

  await openHousehold(page);
  const sheet = await openBasic(page, SONS);
  const days = sheet.getByRole("group", { name: "Days", exact: true });
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await expect(days.getByRole("button", { name: d, exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const d of ["Sun", "Sat"]) await expect(days.getByRole("button", { name: d, exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(sheet.getByText("Pick at least one main to start.")).toBeVisible();

  await pick(page, "Mains", "Turkey sandwich");
  await pick(page, "Mains", "Cheese quesadilla");
  await pick(page, "Sides", "Apple");
  await pick(page, "Snacks", "Granola bar");
  await expect(sheet.getByText("This week: 5 lunchboxes.")).toBeVisible();
  await expectPadded(page, sheet);
  await page.screenshot({ path: `${shots}/basics-editor.png` });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  const row = page.getByTestId("basics-row").filter({ hasText: SONS });
  const summary = "Turkey sandwich, cheese quesadilla and 2 more · Mon to Fri";
  await expect(row).toContainText(summary);
  await page.reload();
  await unfold(page);
  await expect(page.getByTestId("basics-row").filter({ hasText: SONS })).toContainText(summary);
  await page.screenshot({ path: `${shots}/basics-section.png`, fullPage: true });
  await page.getByTestId("basics-section").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/basics-section-crop.png` });

  // The list has every food of the week, in whole-week amounts.
  const { turkey, quesadilla } = mainDays(5);
  await gotoList(page);
  expect(await listAmount(page, "sandwich bread")).toMatch(new RegExp(`^${turkey * 2} oz$`, "m"));
  expect(await listAmount(page, "sliced turkey")).toMatch(new RegExp(`^${turkey * 2} oz$`, "m"));
  expect(await listAmount(page, "flour tortillas")).toMatch(new RegExp(`^${quesadilla}$`, "m"));
  expect(await listAmount(page, "apples")).toMatch(/^5$/m);
  expect(await listAmount(page, "granola bars")).toMatch(/^5$/m);

  // The week: one card, no heading of its own, and the budget says what it added.
  await page.goto("/week");
  await expect(card(page)).toContainText("5 lunchboxes");
  await expect(card(page)).toContainText("Son 5");
  await expect(card(page)).toContainText("School Mon to Fri");
  await expect(card(page)).toContainText("Breakfasts and lunchboxes add about $", { timeout: 20_000 });
  await expect.poll(async () => (await readWeekBudget(page)).totalCents, { timeout: 20_000 }).toBeGreaterThan(before);
  await page.screenshot({ path: `${shots}/basics-card.png`, fullPage: true });
});

test("Cast Iron (dark) screenshots of the lunchbox editor, the section, the week card and the school days", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  await setLook(page, "dark");
  await createHousehold(page, "basics-castiron");
  await openHousehold(page);
  const sheet = await openBasic(page, SONS);
  await pick(page, "Mains", "Turkey sandwich");
  await pick(page, "Mains", "Cheese quesadilla");
  await pick(page, "Sides", "Apple");
  await pick(page, "Snacks", "Granola bar");
  await expect(sheet.getByText("This week: 5 lunchboxes.")).toBeVisible();
  await expectPadded(page, sheet);
  await settled(page);
  await page.screenshot({ path: `${shots}/basics-editor-castiron.png` });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("basics-row").filter({ hasText: SONS })).toContainText("Mon to Fri");
  await page.screenshot({ path: `${shots}/basics-section-castiron.png`, fullPage: true });
  await page.getByTestId("basics-section").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/basics-section-crop-castiron.png` });

  await page.goto("/week");
  await expect(card(page)).toContainText("5 lunchboxes");
  await expect(card(page)).toContainText("Breakfasts and lunchboxes add about $", { timeout: 20_000 });
  await page.screenshot({ path: `${shots}/basics-card-castiron.png`, fullPage: true });
  await card(page).getByRole("button", { name: "Change" }).click();
  const school = page.getByRole("dialog", { name: "School days this week" });
  await expect(school).toBeVisible();
  for (const day of ["Thursday", "Friday"]) {
    await school.getByRole("radiogroup", { name: day, exact: true }).getByRole("radio", { name: "No school" }).click();
  }
  await expect(school.getByText("3 lunchboxes this week, down from 5. Next week is back to normal.")).toBeVisible();
  await settled(page);
  await page.screenshot({ path: `${shots}/basics-school-days-castiron.png` });
});

test("a day off for the week: every child loses it, next week is back to normal", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page, "basics-off");
  await openHousehold(page);
  await setUpSon(page);
  await page.goto("/week");
  await expect(card(page)).toContainText("5 lunchboxes");

  await card(page).getByRole("button", { name: "Change" }).click();
  const sheet = page.getByRole("dialog", { name: "School days this week" });
  await expect(sheet).toBeVisible();
  for (const day of ["Thursday", "Friday"]) {
    await sheet.getByRole("radiogroup", { name: day, exact: true }).getByRole("radio", { name: "No school" }).click();
  }
  await expect(sheet.getByText("3 lunchboxes this week, down from 5. Next week is back to normal.")).toBeVisible();
  await page.screenshot({ path: `${shots}/basics-school-days.png` });
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(card(page)).toContainText("3 lunchboxes");
  await expect(card(page)).toContainText("No school Thu and Fri");

  const { turkey } = mainDays(3);
  await gotoList(page);
  // The list may show the week it saved before the day off for a moment; it settles on the new amounts.
  await expect.poll(() => listAmount(page, "apples"), { timeout: 15_000 }).toMatch(/^3$/m);
  await expect.poll(() => listAmount(page, "sandwich bread"), { timeout: 15_000 }).toMatch(new RegExp(`^${turkey * 2} oz$`, "m"));

  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  const { data, error } = await sb.from("weeks").select("days_off").eq("id", week.id).single();
  expect(error).toBeNull();
  expect([...(data?.days_off ?? [])].sort()).toEqual(["fri", "thu"]);
});

test("weekday breakfasts: the week line, who skips what, and the list", async ({ page }) => {
  const email = await createHousehold(page, "basics-breakfast");
  await seedDinnerOnDay(email, "sat", { name: "Saturday soup" });
  await page.goto("/week");
  const before = (await readWeekBudget(page)).totalCents;

  await openHousehold(page);
  const sheet = await openBasic(page, "Weekday breakfasts");
  await pick(page, "Breakfasts", "Oatmeal with berries");
  await pick(page, "Breakfasts", "Eggs, toast and bacon");
  // The rotation carries across weeks, so which breakfast takes Mon, Wed and Fri depends on the week.
  const oatsFirst = (weekIndex(thisWeekStart()) * 5) % 2 === 0;
  await expect(sheet.getByText(oatsFirst ? "This week: oatmeal Mon, Wed and Fri, eggs Tue and Thu." : "This week: eggs Mon, Wed and Fri, oatmeal Tue and Thu.")).toBeVisible();
  await expect(sheet.getByText("Mom skips the bacon. Kids get smaller helpings.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  await gotoList(page);
  for (const food of ["rolled oats", "eggs", "bacon"]) await expect(listRow(page, food).first()).toBeVisible();

  await page.goto("/week");
  await expect(card(page)).toContainText("Breakfasts");
  await expect.poll(async () => (await readWeekBudget(page)).totalCents, { timeout: 20_000 }).toBeGreaterThan(before);
});

test("your own snack: a name is needed, then it is on the list", async ({ page }) => {
  await createHousehold(page, "basics-own");
  await openHousehold(page);
  const sheet = await openBasic(page, SONS);
  await pick(page, "Mains", "Turkey sandwich");
  await sheet.getByRole("group", { name: "Snacks", exact: true }).getByRole("button", { name: "+ Your own" }).click();
  await sheet.getByRole("button", { name: "Add to snacks" }).click();
  await expect(sheet.getByText("Give it a name.")).toBeVisible();

  await sheet.getByLabel("What is it?").fill("Seaweed snacks");
  await sheet.getByLabel("In one lunchbox").fill("1");
  await sheet.getByRole("radiogroup", { name: "Unit" }).getByRole("radio", { name: "each" }).click();
  await sheet.getByRole("button", { name: "Add to snacks" }).click();
  await expect(pickChip(page, "Snacks", "Seaweed snacks")).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  await gotoList(page);
  await expect(listRow(page, "seaweed snacks")).toBeVisible();
});

test("allergy: the line is on the editor, the section row and the week card, and never says safe", async ({ page }) => {
  const people: PersonInput[] = FAMILY.map((p, i) => (i === 4 ? { ...p, allergies: ["peanuts", "tree nuts"] } : p));
  await createHousehold(page, "basics-allergy", people);
  await openHousehold(page);

  // Son has no allergy: no mark, no standing line.
  const son = await openBasic(page, SONS);
  await expect(pickChip(page, "Snacks", "Trail mix")).toHaveAttribute("aria-pressed", "false");
  await expect(son.getByRole("button", { name: "Trail mix, allergy warning" })).toHaveCount(0);
  await expect(son.getByText("Packaged foods vary. Check every label.")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(son).toBeHidden();

  const sheet = await openBasic(page, "Daughter (4)’s lunchbox");
  await expect(sheet.getByText("Packaged foods vary. Check every label.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Trail mix, allergy warning" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Granola bar, allergy warning" })).toBeVisible();
  await expect(sheet.getByRole("note")).toHaveCount(0);

  await pick(page, "Snacks", "Trail mix");
  await expect(sheet.getByText("Tree nut allergy: Daughter (4)").first()).toBeVisible();
  await expect(sheet.getByText("Peanut allergy: Daughter (4)").first()).toBeVisible();
  await expect(sheet.getByRole("note").filter({ hasText: "Tree nut allergy" })).toContainText("Check labels.");
  await expect(sheet.getByRole("note").filter({ hasText: "Peanut allergy" })).toContainText("Check labels.");
  await expect(sheet).not.toContainText(/recipe/i);
  expect(await page.locator("body").innerText()).not.toMatch(WORDS_NEVER);

  await pick(page, "Mains", "Turkey sandwich");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("basics-section")).toContainText("Tree nut allergy");
  expect(await page.locator("body").innerText()).not.toMatch(WORDS_NEVER);

  await page.goto("/week");
  await expect(card(page)).toContainText("Tree nut allergy");
  await expect(card(page)).toContainText("Packaged foods vary. Check every label.");
  expect(await page.locator("body").innerText()).not.toMatch(WORDS_NEVER);
});

test("Daughter (4) on Tuesday and Thursday only", async ({ page }) => {
  await createHousehold(page, "basics-days");
  await openHousehold(page);
  const sheet = await openBasic(page, "Daughter (4)’s lunchbox");
  await pick(page, "Mains", "Turkey sandwich");
  const days = sheet.getByRole("group", { name: "Days", exact: true });
  for (const d of ["Mon", "Wed", "Fri"]) await days.getByRole("button", { name: d, exact: true }).click();
  await expect(sheet.getByText("This week: 2 lunchboxes.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("basics-row").filter({ hasText: "Daughter (4)’s lunchbox" })).toContainText("Tue and Thu");
});

test("deleting a child removes their lunchbox and their foods", async ({ page }) => {
  await createHousehold(page, "basics-delete");
  await openHousehold(page);
  const sheet = await openBasic(page, "Daughter (4)’s lunchbox");
  await pick(page, "Mains", "Hummus and pita");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await gotoList(page);
  await expect(listRow(page, "pita bread")).toBeVisible();

  await openHousehold(page);
  await expect(page.getByTestId("person-row")).toHaveCount(5);
  await page.getByTestId("person-row").last().click();
  const form = page.getByRole("form", { name: "Edit Daughter" }).last();
  await form.getByRole("button", { name: "Delete" }).click();
  await form.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("person-row")).toHaveCount(4);
  await expect(page.getByTestId("basics-row")).toHaveCount(3);
  await expect(page.getByTestId("basics-section")).not.toContainText("Daughter (4)");

  await gotoList(page);
  await expect(listRow(page, "pita bread")).toHaveCount(0);
});

test("two phones: a saved lunchbox and a day off reach the other card within 5 seconds", async ({ page, browser }) => {
  await createHousehold(page, "basics-two");
  const partner = await joinAsPartner(page, browser);
  await routeFoodImages(partner.page);
  await expect(partner.page.getByTestId("basics-card")).toHaveCount(0);

  await openHousehold(page);
  await setUpSon(page);
  await expect(partner.page.getByTestId("basics-card")).toContainText("5 lunchboxes", { timeout: 5000 });

  await page.goto("/week");
  await card(page).getByRole("button", { name: "Change" }).click();
  const sheet = page.getByRole("dialog", { name: "School days this week" });
  await sheet.getByRole("radiogroup", { name: "Thursday", exact: true }).getByRole("radio", { name: "No school" }).click();
  await expect(partner.page.getByTestId("basics-card")).toContainText("No school Thu", { timeout: 5000 });
  await partner.context.close();
});

test("offline: the list keeps the lunchbox rows and the editor cannot save", async ({ page, context }) => {
  await createHousehold(page, "basics-offline");
  await openHousehold(page);
  await setUpSon(page);

  await gotoList(page);
  await expect(listRow(page, "apples")).toBeVisible();
  await context.setOffline(true);
  await expect(listRow(page, "apples")).toBeVisible();
  await expect(listRow(page, "granola bars")).toBeVisible();
  await context.setOffline(false);

  await openHousehold(page);
  await expect(page.getByTestId("basics-row").filter({ hasText: SONS })).toContainText("Mon to Fri");
  await context.setOffline(true);
  const sheet = await openBasic(page, SONS);
  await expect(sheet.getByText("You’re offline. Connect to change this.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await context.setOffline(false);
});

test("a failed read never shows a cheaper week", async ({ page }) => {
  const email = await createHousehold(page, "basics-failed");
  // The read fails from the start, so the week screen the phone is on cannot save the new list for offline use either.
  await page.route("**/rest/v1/basics*", (r) => r.abort());
  await seedLunchbox(email, "Son", [LUNCH_MAINS[0], LUNCH_SIDES[0], LUNCH_SNACKS[0]]);

  // A phone with nothing saved for offline use: the read fails, so the list says so and shows no rows.
  await openHousehold(page);
  await page.evaluate(() => {
    for (const k of Object.keys(window.localStorage)) if (/^(list:|list-week$|list-queue)/.test(k)) window.localStorage.removeItem(k);
  });
  await page.goto("/list");
  await expect(page.getByText("Couldn’t load your list.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("list-row")).toHaveCount(0);
  await page.unroute("**/rest/v1/basics*");

  // A phone that loaded it once keeps the rows it had, the apples included.
  await gotoList(page);
  await expect(listRow(page, "apples")).toBeVisible();
  await page.route("**/rest/v1/basics*", (r) => r.abort());
  await page.reload();
  await expect(listRow(page, "apples")).toBeVisible();
  await expect(listRow(page, "granola bars")).toBeVisible();
});

test("a breakfast slot dinner adds nothing to the list yet", async ({ page }) => {
  const email = await createHousehold(page, "basics-slot");
  await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  const dinner = await sb.from("week_meals").select("meal_id").eq("week_id", week.id).eq("slot", "dinner").single();
  expect(dinner.error).toBeNull();
  const seeded = await sb
    .from("week_meals")
    .insert({ household_id: household.id, week_id: week.id, day: "tue", slot: "breakfast", meal_id: dinner.data!.meal_id });
  expect(seeded.error).toBeNull();

  // The breakfast copy of the tacos adds nothing: the chicken is still the one dinner's 11.2 oz.
  await gotoList(page);
  expect(await listAmount(page, "Boneless chicken thighs")).toMatch(/^11 oz$/m);
});

/** Waits for a sheet's growing animation to end before measuring where controls rest. */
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

test("taps are 44 px: day buttons, chips, the unit choice, Change, the radios and the rows", async ({ page }) => {
  await createHousehold(page, "basics-taps");
  await openHousehold(page);
  await expect(page.getByTestId("basics-row").first()).toContainText("Not set up yet");
  await expectBig([page.getByTestId("basics-row")]);
  const sheet = await openBasic(page, SONS);
  await pick(page, "Mains", "Turkey sandwich");
  await sheet.getByRole("group", { name: "Snacks", exact: true }).getByRole("button", { name: "+ Your own" }).click();
  await settled(page);
  await expectBig([
    sheet.getByRole("group", { name: "Days", exact: true }).getByRole("button"),
    sheet.getByRole("group", { name: "Mains", exact: true }).getByRole("button"),
    sheet.getByRole("group", { name: "Sides", exact: true }).getByRole("button"),
    sheet.getByRole("group", { name: "Snacks", exact: true }).getByRole("button"),
    sheet.getByRole("radiogroup", { name: "Unit" }).getByRole("radio"),
  ]);
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  await page.goto("/week");
  await expect(card(page)).toBeVisible();
  await card(page).getByRole("button", { name: "Change" }).click();
  const school = page.getByRole("dialog", { name: "School days this week" });
  await expect(school.getByRole("radio").first()).toBeVisible();
  await settled(page);
  await expectBig([school.getByRole("radio"), school.getByRole("button", { name: "Done" })]);
  await school.getByRole("button", { name: "Done" }).click();
  await expectBig([card(page).getByRole("button", { name: "Change" })]);
});

test("the editor fits 360 px with a pick name of 60 characters", async ({ page }) => {
  await createHousehold(page, "basics-360");
  await openHousehold(page);
  const sheet = await openBasic(page, SONS);
  const name = `${"Crunchy ".repeat(7)}Zzzz`;
  expect(name).toHaveLength(60);
  await sheet.getByRole("group", { name: "Snacks", exact: true }).getByRole("button", { name: "+ Your own" }).click();
  await sheet.getByLabel("What is it?").fill(name);
  await sheet.getByLabel("In one lunchbox").fill("1");
  await sheet.getByRole("button", { name: "Add to snacks" }).click();
  await expect(pickChip(page, "Snacks", name)).toBeVisible();
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // A sheet scrolls inside the page, so "content under the nav" does not apply to it.
  expect((await audit(page)).filter((p) => p.what !== "content under the nav or bottom edge").map((p) => `${p.what}: ${p.detail}`)).toEqual([]);
});
