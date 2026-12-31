import { expect, test, type Page } from "@playwright/test";
import { createHousehold, FAMILY, joinAsPartner, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedPastDinner } from "./helpers/db";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { addFromSearch } from "./helpers/flows-a";
import { cookDouble, getOrCreateWeek, listWeekMeals, setWeekMeal } from "../lib/db/queries/weeks";
import { getMyHousehold } from "../lib/db/queries/household";
import { listFavorites } from "../lib/db/queries/meals";
import { doubleServings } from "../lib/domain/leftovers";
import { addDays, previousWeekStart } from "../lib/week/format";
import { todayIn, weekStartFor, type Day } from "../lib/domain/weeks";
import { nightOf } from "./helpers/week";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other add-meal specs.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, info) => {
  await routeFoodImages(page);
  // Every night is still ahead, except where a dinner already eaten is asked about on the real day.
  if (!info.title.includes("how was dinner")) await pinToday(page, "sun");
});

const DAY_IDS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const dayId = (ymd: string): Day => DAY_IDS[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
const weekday = (ymd: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");

async function plan(page: Page, day: Day, query = "tacos", card = "Chicken tacos · Allrecipes") {
  await addFromSearch(page, { day, query, pick: card });
}

const dayRow = (page: Page, day: string) => nightOf(page, day);
const sheet = (page: Page) => page.getByRole("dialog");
const picker = (page: Page) => page.getByTestId("night-picker");
const open = async (page: Page, day: string) => {
  await dayRow(page, day).getByRole("button").click();
  await expect(sheet(page)).toBeVisible();
};
const night = (page: Page, label: string) => picker(page).locator("label", { hasText: label });

/** What the list buys: each row's first amount, and how many rows there are. */
async function readList(page: Page): Promise<{ rows: number; amount: (food: string) => Promise<number> }> {
  await page.goto("/list");
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  const rows = page.getByTestId("list-row");
  return {
    rows: await rows.count(),
    amount: async (food) => {
      // How much the week needs, beside the name.
      const need = await rows.filter({ hasText: food }).first().getByTestId("row-need").innerText();
      // "11 oz", "1½ lb", "¼ lb": amounts are written with kitchen fractions.
      const m = /(\d*)([¼½¾]?)\s*(oz|lb|g|kg)?/.exec(need.trim());
      if (!m || !(m[1] || m[2])) throw new Error(`no amount in "${need}"`);
      const n = Number(m[1]) + ({ "¼": 0.25, "½": 0.5, "¾": 0.75 }[m[2]] ?? 0);
      return m[3] === "lb" ? n * 16 : m[3] === "kg" ? n * 1000 : n;
    },
  };
}

/** Two dinners' chicken is 22.4 oz, shown as 1½ lb. */
const QUARTER_POUND = 0.1;

type ListReading = Awaited<ReturnType<typeof readList>>;
/** Waits for the list to show `want` for this food, within 2%. Pass more for a weight over a pound: those are shown to the quarter pound. */
async function expectAmount(list: ListReading, food: string, want: number, within = 0.02) {
  await expect.poll(async () => Math.abs((await list.amount(food)) / want - 1), { timeout: 10_000 }).toBeLessThan(within);
}

async function backToWeek(page: Page) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(/\/week$/);
}

/** Chicken tacos on Wednesday; the cook double flow up to the picker. */
async function openPicker(page: Page) {
  await open(page, "wed");
  await page.getByRole("button", { name: "Cook double" }).click();
  await expect(picker(page)).toBeVisible();
}

async function cookDoubleTo(page: Page, label: string) {
  await openPicker(page);
  await night(page, label).click();
  await picker(page).getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(page.getByTestId("cook-double")).toContainText("Cooking double");
}

test("cook double, move it, take it off: the week, the sheet and the list agree", async ({ page }, testInfo) => {
  // A long flow: 17-18 s locally on WebKit, which runs past 30 s on the slower CI runners (Dec 14: timed out on two
  // branches that do not touch it, passes 3/3 locally on main). The same allowance as the other long iPhone flows.
  test.slow(testInfo.project.name === "iphone-17");
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  await createHousehold(page);
  await plan(page, "wed");
  const first = await readList(page);
  const chicken0 = await first.amount("chicken");
  const tortillas0 = await first.amount("tortillas");
  await backToWeek(page);

  await open(page, "wed");
  await expect(page.getByRole("button", { name: "Fewer leftovers" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More leftovers" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cook double" })).toBeVisible();
  await page.getByRole("button", { name: "Cook double" }).click();

  await expect(picker(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1); // one dialog at a time
  await expect(picker(page).getByRole("radio")).toHaveCount(4);
  for (const label of ["Thursday", "Friday", "Saturday", "No set night"]) await expect(night(page, label)).toBeVisible();
  await expect(picker(page).getByRole("heading", { name: "Cook double" })).toBeFocused();
  await expect(picker(page).getByRole("radio", { name: /^Thursday/ })).toBeChecked();
  await expect(picker(page).getByText("Mom’s black beans double too.")).toBeVisible();
  await expect(picker(page).getByText("Leftovers are best within 3 to 4 days.")).toBeVisible();
  for (const control of [picker(page).getByRole("button", { name: "Cook double", exact: true }), ...(await night(page, "").all())]) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: `${shots}/leftovers-picker.png` });

  await night(page, "Friday").click();
  await expect(picker(page).getByText("Friday adds nothing to the list and nothing to the budget.")).toBeVisible();
  await picker(page).getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(page.getByTestId("cook-double")).toContainText("Cooking double");
  await expect(page.getByTestId("cook-double")).toContainText("Leftovers on Friday");
  await page.screenshot({ path: `${shots}/leftovers-done-box.png` });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(dayRow(page, "wed")).toContainText("cooking double");
  await expect(dayRow(page, "fri")).toContainText("Leftovers");
  await expect(dayRow(page, "fri")).toContainText("Chicken tacos, from Wednesday");
  await page.screenshot({ path: `${shots}/leftovers-week.png`, fullPage: true });

  const doubled = await readList(page);
  // The list may show the copy it kept from the last visit for a moment, so read until it has caught up.
  await expectAmount(doubled, "chicken", 2 * chicken0, QUARTER_POUND);
  // Counts are bought whole: 12 tortillas for one dinner is 11.4 rounded up; twice that is 22.8, so 23.
  expect(tortillas0).toBe(12);
  await expectAmount(doubled, "tortillas", 23);
  expect(doubled.rows).toBe(first.rows);
  await backToWeek(page);

  // Move it to Saturday from the leftovers sheet.
  await open(page, "fri");
  await expect(sheet(page)).toContainText("Nothing to buy for Friday. It’s all on Wednesday’s list, Mom’s black beans too.");
  await expect(sheet(page)).toContainText("Cooked Wednesday, 2 days before");
  await expect(sheet(page).getByRole("button", { name: "Take off Friday" })).toHaveCSS("color", "rgb(168, 18, 58)");
  await sheet(page).getByRole("button", { name: "Move to another night" }).click();
  await expect(picker(page)).toContainText("Move the leftovers");
  await page.screenshot({ path: `${shots}/leftovers-move-picker.png` });
  // Back returns to the leftovers sheet with focus on the button that opened the picker.
  await picker(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect(sheet(page).getByRole("button", { name: "Move to another night" })).toBeFocused();
  await sheet(page).getByRole("button", { name: "Move to another night" }).click();
  await expect(picker(page).getByRole("radio", { name: /^Friday/ })).toBeChecked();
  await expect(night(page, "Friday")).toContainText("where they are now");
  await night(page, "Saturday").click();
  await picker(page).getByRole("button", { name: "Move", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(dayRow(page, "sat")).toContainText("Leftovers");
  await expect(dayRow(page, "fri")).toContainText("Add a dinner");

  // Take it off: the cooking night goes back to the usual amount.
  await open(page, "sat");
  await expect(sheet(page)).toContainText("Taking it off puts Wednesday back to the usual amount.");
  await sheet(page).getByRole("button", { name: "Take off Saturday" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(dayRow(page, "sat")).toContainText("Add a dinner");
  await expect(dayRow(page, "wed")).not.toContainText("cooking double");
  const back = await readList(page);
  await expectAmount(back, "chicken", chicken0);
  await expectAmount(back, "tortillas", tortillas0);
  expect(back.rows).toBe(first.rows);
});

test("cook double with no set night, and back to the usual amount", async ({ page }) => {
  await createHousehold(page);
  await plan(page, "wed");
  const before = await (await readList(page)).amount("chicken");
  await backToWeek(page);

  await cookDoubleTo(page, "No set night");
  await expect(page.getByTestId("cook-double")).toContainText("No leftovers night. Extra for lunches.");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(nightOf(page, "wed")).toContainText("cooking double");
  await expect(page.locator('[data-testid^="day-row-"]').filter({ hasText: "Leftovers" })).toHaveCount(0);
  await expectAmount(await readList(page), "chicken", 2 * before, QUARTER_POUND);
  await backToWeek(page);

  await open(page, "wed");
  await page.getByTestId("cook-double").getByRole("button", { name: "Change leftovers night", exact: true }).click();
  await picker(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByTestId("cook-double").getByRole("button", { name: "Change" })).toBeFocused();
  await page.getByTestId("cook-double").getByRole("button", { name: "Change" }).click();
  await picker(page).getByRole("button", { name: "Back to the usual amount" }).click();
  await expect(page.getByRole("button", { name: "Cook double" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cook double" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expectAmount(await readList(page), "chicken", before);
});

test("taking the cooking night off takes its leftovers night too", async ({ page }) => {
  await createHousehold(page);
  await plan(page, "wed");
  await cookDoubleTo(page, "Friday");
  await page.getByRole("button", { name: "Close" }).click();

  await open(page, "wed");
  const note = page.getByText("Friday’s leftovers come off too.");
  const button = page.getByRole("button", { name: "Take off Wednesday" });
  await expect(note).toBeVisible();
  await expect(button).toHaveCSS("color", "rgb(168, 18, 58)");
  expect((await note.boundingBox())!.y).toBeLessThan((await button.boundingBox())!.y);
  await button.click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(dayRow(page, "wed")).toContainText("Add a dinner");
  await expect(dayRow(page, "fri")).toContainText("Add a dinner");
});

test("on the last night of the week there is only no set night", async ({ page }) => {
  await createHousehold(page);
  await plan(page, "sat");
  await open(page, "sat");
  await page.getByRole("button", { name: "Cook double" }).click();
  await expect(picker(page).getByRole("radio")).toHaveCount(1);
  await expect(night(page, "No set night")).toBeVisible();
  await expect(picker(page)).toContainText(
    "Saturday is the last night of this week, so there’s no later night for leftovers. You can still cook double for lunches.",
  );
});

test("a night with a dinner cannot be chosen", async ({ page }) => {
  await createHousehold(page);
  await plan(page, "wed");
  await plan(page, "thu", "lasagna", "Easy lasagna · Spoonacular");
  await openPicker(page);
  const thursday = picker(page).getByRole("radio", { name: /^Thursday/ });
  await expect(thursday).toBeDisabled();
  await expect(thursday).toHaveAccessibleDescription(/Easy lasagna is planned/);
  await expect(night(page, "Thursday")).toContainText("Easy lasagna is planned");
  // The first free night is chosen instead.
  await expect(picker(page).getByRole("radio", { name: /^Friday/ })).toBeChecked();
});

test("two phones: each change shows on the other phone, and a night taken in between is explained", async ({ page, browser }) => {
  test.slow(); // two phones, a dozen steps: each wait is still held to 5 s, only the whole story gets longer
  // Phone 1 hears nothing from the server while this is set, so its picker can go stale on purpose.
  let hold = false;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!hold) ws.send(m);
    });
  });

  const email = await createHousehold(page);
  await plan(page, "wed");
  const { context, page: b } = await joinAsPartner(page, browser);
  await pinToday(b, "sun");
  await b.goto("/week");
  await page.goto("/week");
  await expect(page.locator('[data-live="on"]')).toBeAttached();
  await expect(b.locator('[data-live="on"]')).toBeAttached();
  await expect(dayRow(b, "wed")).toContainText("Chicken tacos");

  await cookDoubleTo(page, "Friday");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(dayRow(b, "fri")).toContainText("Leftovers", { timeout: 5000 });
  await expect(dayRow(b, "wed")).toContainText("cooking double", { timeout: 5000 });

  // Phone 1 opens the picker to move it; phone 2 puts a dinner on Saturday meanwhile.
  await open(page, "fri");
  await page.getByRole("button", { name: "Move to another night" }).click();
  await expect(night(page, "Saturday")).toBeVisible();
  hold = true;
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const [meal] = await listFavorites(sb, household.id);
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  await setWeekMeal(sb, week.id, "sat", "dinner", meal.id);
  await expect(dayRow(b, "sat")).toContainText("Chicken tacos", { timeout: 5000 });
  await night(page, "Saturday").click();
  await picker(page).getByRole("button", { name: "Move", exact: true }).click();
  await expect(picker(page).getByRole("alert")).toHaveText("Saturday was just taken. Pick another night.");
  hold = false;
  // The choices were rebuilt from fresh rows: Saturday cannot be chosen now, nothing is picked behind the person's back,
  // and the leftovers are still on Friday.
  await expect(picker(page).getByRole("radio", { name: /^Saturday/ })).toBeDisabled();
  await expect(picker(page).getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(picker(page).getByRole("alert")).toHaveText("Saturday was just taken. Pick another night.");
  await expect(dayRow(b, "fri")).toContainText("Leftovers");

  // Move to Thursday instead: phone 2 sees it.
  await night(page, "Thursday").click();
  await picker(page).getByRole("button", { name: "Move", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(dayRow(b, "thu")).toContainText("Leftovers", { timeout: 5000 });
  await expect(dayRow(b, "fri")).toContainText("Add a dinner", { timeout: 5000 });

  // Phone 1 takes it off: phone 2 sees both rows go back.
  await open(page, "thu");
  await sheet(page).getByRole("button", { name: "Take off Thursday" }).click();
  await expect(dayRow(b, "thu")).toContainText("Add a dinner", { timeout: 5000 });
  await expect(dayRow(b, "wed")).not.toContainText("cooking double", { timeout: 5000 });
  await context.close();
});

test("cook double again after someone leaves the household keeps the leftovers night", async ({ page }) => {
  const email = await createHousehold(page);
  await plan(page, "wed");
  const single = await (await readList(page)).amount("chicken");
  await backToWeek(page);
  await cookDoubleTo(page, "Friday");
  await page.getByRole("button", { name: "Close" }).click();

  // The youngest leaves: 3.8 servings become 3.3.
  const sb = await clientFor(email);
  await sb.from("people").delete().eq("age", 4);
  await page.goto("/week");
  await expect(dayRow(page, "wed")).toBeVisible();

  await open(page, "wed");
  await page.getByTestId("cook-double").getByRole("button", { name: "Change" }).click();
  await expect(picker(page).getByRole("radio", { name: /^Friday/ })).toBeChecked();
  await picker(page).getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(page.getByTestId("cook-double")).toContainText("Leftovers on Friday");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(dayRow(page, "fri")).toContainText("Leftovers");
  const list = await readList(page);
  // Twice a dinner for the smaller household is less than twice the old dinner (and not the stale copy of it).
  await expect.poll(() => list.amount("chicken"), { timeout: 10_000 }).toBeLessThan(2 * single * 0.95);
});

test("repeat keeps a doubled dinner and its leftovers night", async ({ page }) => {
  const email = await createHousehold(page);
  await plan(page, "thu"); // gives the household a meal
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const [meal] = await listFavorites(sb, household.id);
  const last = await getOrCreateWeek(sb, household.id, previousWeekStart(thisWeekStart()));
  await setWeekMeal(sb, last.id, "mon", "dinner", meal.id);
  const [mon] = await listWeekMeals(sb, last.id);
  await cookDouble(sb, mon, doubleServings(3.8), "wed");

  await page.goto("/week?repeat=1");
  await page.getByRole("button", { name: "Copy dinners" }).click();
  await expect(dayRow(page, "mon")).toContainText("cooking double");
  await expect(dayRow(page, "wed")).toContainText("Leftovers");
  await expect(dayRow(page, "wed")).toContainText("Chicken tacos, from Monday");
  await expect(dayRow(page, "thu")).toContainText("Chicken tacos"); // what was planned stays
});

test("a recipe: a leftovers night counts as a planned night", async ({ page }) => {
  const email = await createHousehold(page);
  await plan(page, "mon");
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const [meal] = await listFavorites(sb, household.id);
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  const [mon] = await listWeekMeals(sb, week.id);
  await cookDouble(sb, mon, doubleServings(3.8), "tue");

  const pick = page.getByRole("dialog", { name: "Add to a night" });
  await page.goto("/favorites");
  await page.getByTestId("recipe-row").getByRole("link").click();
  await page.getByRole("button", { name: "Add to a night" }).click();
  await expect(pick.getByRole("radio", { name: /^Tuesday/ })).toBeDisabled(); // the leftovers night
  await pick.locator("label", { hasText: "Sunday" }).click();
  await pick.getByRole("button", { name: "Add to Sunday" }).click();
  await expect(pick).toHaveCount(0);

  for (const day of ["wed", "thu", "fri", "sat"] as const) await setWeekMeal(sb, week.id, day, "dinner", meal.id);
  await page.goto("/favorites");
  await page.getByTestId("recipe-row").getByRole("link").click();
  await page.getByRole("button", { name: "Add to a night" }).click();
  await expect(pick.getByText("Every night left this week has a dinner. Try next week.")).toBeVisible();
});

test("offline: the leftovers buttons are off, with a line that says why", async ({ page, context }) => {
  await createHousehold(page);
  await plan(page, "wed");
  await open(page, "wed");
  await expect(page.getByRole("button", { name: "Cook double" })).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByRole("button", { name: "Cook double" })).toBeDisabled();
  await expect(page.getByText("You’re offline. Connect to change this week.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Take off Wednesday" })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Cook double" })).toBeEnabled();
});

test("a dinner that is gone is explained on the week once the sheet closes", async ({ page }) => {
  // The page hears nothing live, so its sheet is stale when the dinner is taken off elsewhere.
  let hold = false;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!hold) ws.send(m);
    });
  });
  const email = await createHousehold(page);
  await plan(page, "wed");
  await page.goto("/week");
  await expect(page.locator('[data-live="on"]')).toBeAttached();
  await openPicker(page);
  hold = true;
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const week = await getOrCreateWeek(sb, household.id, thisWeekStart());
  await setWeekMeal(sb, week.id, "wed", "dinner", null);
  await picker(page).getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  // The notice is put into a live region that was already there, so it is read out.
  await expect(page.getByTestId("week-status")).toHaveRole("status");
  await expect(page.getByTestId("week-status").getByTestId("week-notice")).toBeVisible();
  await expect(page.getByTestId("week-notice")).toContainText("That dinner is gone.");
  await expect(dayRow(page, "wed")).toContainText("Add a dinner");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByTestId("week-notice")).toHaveCount(0);
  await expect(page.getByTestId("week-status")).toBeAttached();
});

test("a leftovers night keeps the allergy warning: on its tile, in the picker and on its sheet, with no leave-out or swap", async ({ page }) => {
  test.slow(test.info().project.name === "iphone-17"); // onboarding five people with lists, a search and two sheets
  const allergic: PersonInput[] = FAMILY.map((p) => (p.name === "Daughter" && p.age === 4 ? { ...p, allergies: ["tree nuts"] } : p));
  await createHousehold(page, "leftovers-allergy", allergic);
  await page.goto("/week/add?day=wed&slot=dinner");
  await page.getByLabel(/What.s for dinner\?/).fill("soup");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: /^Broccolini quinoa pilaf with toasted almonds · Example Kitchen/ }).click();
  await page.getByRole("button", { name: "Add to Wednesday anyway" }).click();
  await expect(page).toHaveURL(/\/week$/);

  await open(page, "wed");
  await page.getByRole("button", { name: "Cook double" }).click();
  // The picker carries the same warning, read-only, above its main button; there is no extra gate.
  const warning = picker(page).getByTestId("allergy-box");
  await expect(warning).toContainText("check every label");
  const main = picker(page).getByRole("button", { name: "Cook double", exact: true });
  expect((await warning.boundingBox())!.y).toBeLessThan((await main.boundingBox())!.y);
  await night(page, "Friday").click();
  await main.click();
  await expect(page.getByTestId("cook-double")).toContainText("Leftovers on Friday");
  await page.getByRole("button", { name: "Close" }).click();

  const friday = dayRow(page, "fri");
  await expect(friday).toContainText("Leftovers");
  await expect(friday).toContainText("Broccolini quinoa pilaf with toasted almonds, from Wednesday");
  await expect(friday).toContainText("Tree nut allergy: Daughter (4)");

  await open(page, "fri");
  await expect(sheet(page).getByTestId("allergy-box")).toContainText("check every label");
  await expect(sheet(page).getByRole("button", { name: /^(Leave|Swap) / })).toHaveCount(0);
  expect(await sheet(page).innerText()).not.toMatch(/\bsafe\b|nut-free/i);
});


test("how was dinner asks about the cooking night, never about its leftovers night", async ({ page }) => {
  const email = await createHousehold(page);
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  // The cooking night and its leftovers night must share a week: yesterday and today, or, on the week's first
  // day, the two nights before it.
  const today = todayIn(household.time_zone);
  const startsToday = weekStartFor(new Date(`${today}T12:00:00Z`), household.week_start as Day, household.time_zone) === today;
  const { date: cooked } = await seedPastDinner(email, { mealName: "Tuscan white bean soup", daysAgo: startsToday ? 2 : 1 });
  const eaten = addDays(cooked, 1);
  const weekStart = weekStartFor(new Date(`${cooked}T12:00:00Z`), household.week_start as Day, household.time_zone);
  const week = await getOrCreateWeek(sb, household.id, weekStart);
  const cook = (await listWeekMeals(sb, week.id)).find((m) => m.slot === "dinner" && m.day === dayId(cooked) && !m.leftover_of)!;
  await cookDouble(sb, cook, doubleServings(3.8), dayId(eaten));

  // A day on: both nights are behind us. Only the cooking night is asked about.
  await page.clock.setFixedTime(noonLosAngeles(addDays(cooked, 2)));
  await page.goto("/week");
  const card = page.getByTestId("verdict-card");
  await expect(card).toContainText(`How was ${weekday(cooked)}’s dinner?`);
  await expect(card).toContainText("Tuscan white bean soup");
  await card.getByRole("button", { name: "Everyone liked it" }).click();
  await expect(page.getByTestId("verdict-saved")).toContainText("Saved. Everyone liked Tuscan white bean soup.");
  await expect(card).toHaveCount(0);

  // One answer, for the cooking night; the leftovers night is never asked about, now or after a reload.
  await expect
    .poll(async () => (await sb.from("meal_verdicts").select("eaten_on")).data?.map((r) => r.eaten_on))
    .toEqual([cooked]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Dinners" })).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.getByText(`How was ${weekday(eaten)}’s dinner?`)).toHaveCount(0);
});
