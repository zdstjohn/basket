import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Request } from "@playwright/test";
import { openHousehold } from "./helpers/open-household";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedFavorites } from "./helpers/db";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { setLook } from "./helpers/look";
import { answerPlan, countRadio, nextButton, onQuestion, planButton, skipKids } from "./helpers/plan";
import { audit } from "./helpers/audit";
import { signInAs, uniqueEmail } from "./helpers/auth";
import { addFavoriteToDay, seedDinnerOnDay } from "./helpers/flows-a";
import { chooseStore, inviteLink, listTotal, openList } from "./helpers/flows-b";
import { dollarsToCents } from "./helpers/fred-meyer";
import { getMyHousehold } from "../lib/db/queries/household";
import { setBusyChoice } from "../lib/db/queries/busy";
import { saveStaple } from "../lib/db/queries/list";
import { cookDouble, getOrCreateWeek, listWeekMeals, setWeekMeal } from "../lib/db/queries/weeks";
import { doubleServings } from "../lib/domain/leftovers";
import { dinnerDate, weekStartFor, type Day } from "../lib/domain/weeks";
import type { Meal } from "../lib/domain/types";
import { addDays, dayName } from "../lib/week/format";
import {
  almondCurry, chickenBake, eggScramble, falafel, PLAN_MEALS, pilaf, ratatouille, soup,
} from "../lib/fixtures/plan";
import { holdRealtime } from "./helpers/realtime";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other add-meal specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday, so every night of the week is from today on and no night these tests use is tonight's hero.
test.beforeEach(async ({ page }, testInfo) => {
  // android-small runs only the 360 px check (it is the small phone that check is for).
  test.skip(testInfo.project.name === "android-small" && !testInfo.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

const DAYS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const ORZO = "https://www.budgetbytes.com/fake-lemon-orzo-with-peas";
const thisWeekStart = () => weekStartFor(new Date(), "sun", "America/Los_Angeles");
/** Noon in Los Angeles on that day of this week, plus `ms`. */
const noonOn = (day: Day, ms = 0) => new Date(noonLosAngeles(dinnerDate(thisWeekStart(), day)).getTime() + ms);
const joinDays = (list: Day[]) =>
  list.length <= 1 ? list.map(dayName).join("") : `${list.slice(0, -1).map(dayName).join(", ")} and ${dayName(list[list.length - 1])}`;

// ---------------------------------------------------------------------------------------------------------------
// The screen

const night = (page: Page, day: Day) => page.getByTestId(`plan-night-${day}`);
const nights = (page: Page) => page.locator('[data-testid^="plan-night-"]');
const nameOn = (page: Page, day: Day) => night(page, day).getByTestId("plan-name");
/** A night that already has its dinner, under "Already planned". */
const planned = (page: Page, day: Day) => page.getByRole("region", { name: "Already planned" }).getByTestId(`plan-night-${day}`);
const whyButton = (page: Page, day: Day) => night(page, day).getByRole("button", { name: /Why this dinner/ });
const tryAnother = (page: Page, day: Day) => night(page, day).getByRole("button", { name: "Swap" });
const theUseButton = (page: Page) => page.locator('button[aria-describedby="plan-use-note"]');
const underUse = (page: Page) => page.locator("#plan-use-note");
const added = (page: Page) => page.getByTestId("plan-added");
const undo = (page: Page) => added(page).getByRole("button", { name: "Undo" });
const dayRow = (page: Page, day: Day) => page.getByTestId(`day-row-${day}`);
const newRows = (page: Page) => nights(page).filter({ hasText: /, new recipe/ }).filter({ has: page.getByTestId("plan-name") });
const finding = (page: Page) => page.getByText("Finding something new…");
const whySheet = (page: Page) => page.getByRole("dialog", { name: "Why this dinner" });

/** The New recipes count stays at None on this phone: written before every page load. */
async function newCountOff(page: Page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("basket:plan-new-count", "0");
    } catch {
      // No storage on a blank page.
    }
  });
}

/** Plan my week from This week's entry, with the draft on screen and settled (no new recipe still being found). */
async function openPlan(page: Page) {
  if (!/\/week$/.test(page.url())) await page.goto("/week");
  await startPlan(page);
  await draftReady(page);
}

/** This week's entry, then the three questions as they stand: the draft is on its way. */
async function startPlan(page: Page, o: { count?: "None" | "1" | "2" | "3" } = {}) {
  await page.getByTestId("plan-week").click();
  await expect(page).toHaveURL(/\/week\/plan/);
  await answerPlan(page, o);
}

/** The × back to This week. */
async function closePlan(page: Page) {
  await page.getByRole("link", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/week$/);
}

/**
 * setBudget, once the household page has hydrated: on WebKit a value typed before hydration can be put back, and
 * then no save is sent.
 */
async function budgetOf(page: Page, target: number, wiggle: number) {
  await openHousehold(page);
  await page.waitForLoadState("networkidle");
  const saved = () => page.waitForResponse((r) => r.url().includes("/rest/v1/households") && r.request().method() === "PATCH");
  for (const [label, value] of [["Target", target], ["Wiggle room", wiggle]] as const) {
    const field = page.getByLabel(label);
    await field.fill(String(value));
    await Promise.all([saved(), field.press("Tab")]);
  }
}

/** Past "What do you like?" with nothing picked, to the foods with their week read in. */
async function toFoods(page: Page) {
  await expect(onQuestion.likes(page)).toBeVisible();
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await nextButton(page).click();
  await expect(onQuestion.foods(page)).toBeVisible();
}

/** From the first question on, past a draft that is still on its way out. */
async function answerFromTheStart(page: Page) {
  await expect(onQuestion.likes(page)).toBeVisible();
  await answerPlan(page);
}

async function draftReady(page: Page) {
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  await expect(finding(page)).toHaveCount(0, { timeout: 15_000 });
}

/** The drafted dinner's name on each night that has one. */
async function draftNames(page: Page): Promise<Partial<Record<Day, string>>> {
  const out: Partial<Record<Day, string>> = {};
  for (const d of DAYS) {
    const name = nameOn(page, d);
    if ((await name.count()) > 0) out[d] = (await name.innerText()).trim();
  }
  return out;
}

const dayOf = (names: Partial<Record<Day, string>>, meal: string): Day => {
  const d = DAYS.find((x) => names[x] === meal);
  if (!d) throw new Error(`${meal} is not drafted: ${JSON.stringify(names)}`);
  return d;
};

async function tapUse(page: Page) {
  await expect(theUseButton(page)).toBeEnabled();
  await theUseButton(page).click();
}

async function tapUseAndLand(page: Page) {
  await tapUse(page);
  await expect(page).toHaveURL(/\/week$/);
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

async function weekRows(email: string) {
  const { sb, week } = await thisWeek(email);
  return (await listWeekMeals(sb, week.id)).filter((r) => r.slot === "dinner");
}
const rowCount = async (email: string) => (await weekRows(email)).length;
const rowDays = async (email: string) => (await weekRows(email)).map((r) => r.day).sort((a, b) => DAYS.indexOf(a as Day) - DAYS.indexOf(b as Day));

/** The partner's phone: a second signed-in context in the same household, whose email the test keeps. */
async function partnerOf(owner: Page, browser: Browser): Promise<{ context: BrowserContext; page: Page; email: string }> {
  const url = await inviteLink(owner);
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  await routeFoodImages(context);
  const page = await context.newPage();
  await pinToday(page, "sun");
  const email = uniqueEmail("partner");
  await signInAs(page, email);
  await page.goto(url);
  await expect(page).toHaveURL(/\/week$/);
  return { context, page, email };
}

/** A route that waits until released. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { opened, open };
}

/** The nine favorites, the ratatouille on Sunday: eight candidates for the six open nights. */
async function nineWithSunday(page: Page, people: PersonInput[] = FAMILY) {
  const email = await createHousehold(page, "plan", people);
  const ids = await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  return { email, ids };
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

/** Every control inside the open dialog is a full-size tap target that stays on screen. */
async function dialogProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const dialog = document.querySelector("dialog[open]");
    if (!dialog) return ["no dialog open"];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push("horizontal scroll");
    if (dialog.scrollWidth > dialog.clientWidth + 1) out.push("dialog scrolls sideways");
    for (const el of dialog.querySelectorAll<HTMLElement>("button, a, label")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const name = `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      if (r.width < 44 || r.height < 44) out.push(`${name} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${name} is off screen sideways`);
    }
    return out;
  });
}

const cents = async (l: Locator) => dollarsToCents(await l.textContent());

/**
 * Opens the list and waits until it has priced what is on it: its total is above $0 and holds still. The week screen
 * may already have asked for the estimates, so no single response is waited for.
 */
async function listPriced(page: Page) {
  await openList(page);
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

/** Counts this page's calls to the paid routes and checks nothing goes to a spoonacular.com page. */
function watchCalls(page: Page) {
  const calls = { newRecipes: [] as Request[], drafts: 0, kroger: 0, estimates: 0, spoonacular: [] as string[] };
  page.on("request", (r) => {
    const u = r.url();
    if (u.includes("/api/plan/new-recipes")) calls.newRecipes.push(r);
    if (u.includes("/api/kroger/match")) calls.kroger++;
    if (u.includes("/api/estimates")) calls.estimates++;
    if (/^https?:\/\/([^/]*\.)?spoonacular\.com\//.test(u) && r.resourceType() !== "image") calls.spoonacular.push(u);
  });
  page.on("response", (r) => {
    if (r.url().includes("/api/meals/draft")) {
      calls.drafts++;
    }
  });
  return calls;
}

// ---------------------------------------------------------------------------------------------------------------
// The brief's tests

test("draft and use, then Undo: nothing is written before Use, and Undo takes off only the six", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await expect(page.getByTestId("plan-week")).toBeVisible();

  await startPlan(page);
  await draftReady(page);
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await expect(page.getByTestId("plan-total")).toBeVisible();
  for (const d of DAYS.slice(1)) await expect(nameOn(page, d)).toBeVisible();
  await expect(planned(page, "sun")).toBeVisible();
  await expect(nameOn(page, "sun")).toHaveCount(0);
  // No store and no estimates saved yet: every dinner says so, and the meter says the total is low; never $0.
  await expect(night(page, "mon")).toContainText("Not priced yet");
  await expect(page.getByText(/foods? (aren’t|isn’t) priced yet, so this is a little low\./)).toBeVisible();
  await expect(nights(page).filter({ hasText: /Adds about \$0\b/ })).toHaveCount(0);
  expect(await rowCount(email)).toBe(1);

  const before = await draftNames(page);
  await tryAnother(page, "mon").click();
  await expect(nameOn(page, "mon")).not.toHaveText(before.mon!);
  await expect(nameOn(page, "tue")).toHaveText(before.tue!);
  expect(await rowCount(email)).toBe(1);
  const afterTry = await draftNames(page);

  await closePlan(page);
  expect(await rowCount(email)).toBe(1);
  await openPlan(page);
  await expect(page.getByText("Picked earlier today.")).toBeVisible();
  expect(await draftNames(page)).toEqual(afterTry);
  expect(await rowCount(email)).toBe(1);

  // Try another until nothing else fits Monday: at most three taps in all (one is above), then it reads as disabled.
  const exhausted = page.getByText("That’s everything that fits Monday.");
  for (let taps = 1; taps < 3 && !(await exhausted.isVisible()); taps++) {
    const name = await nameOn(page, "mon").innerText();
    await tryAnother(page, "mon").click();
    await expect(async () => {
      expect((await nameOn(page, "mon").innerText()) !== name || (await exhausted.isVisible())).toBe(true);
    }).toPass();
  }
  await expect(exhausted).toBeVisible();
  await expect(tryAnother(page, "mon")).toHaveAttribute("aria-disabled", "true");
  expect(await rowCount(email)).toBe(1);
  const final = await draftNames(page);

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  for (const d of DAYS.slice(1)) await expect(dayRow(page, d)).toContainText(final[d]!);
  await expect(dayRow(page, "sun")).toContainText(ratatouille.name);
  expect(await rowCount(email)).toBe(7);

  // Undo: the six go, Sunday stays.
  await undo(page).click();
  await expect(added(page)).toHaveCount(0);
  for (const d of DAYS.slice(1)) await expect(dayRow(page, d)).toContainText("Add a dinner");
  await expect(dayRow(page, "sun")).toContainText(ratatouille.name);
  await expect.poll(() => rowDays(email)).toEqual(["sun"]);
});

test("Undo after the other phone doubled an added night leaves that night alone", async ({ page, browser }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  const partner = await partnerOf(page, browser);
  await openPlan(page);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");

  const { sb: psb, week } = await (async () => {
    const sb = await db(partner.email);
    const household = (await getMyHousehold(sb))!;
    return { sb, week: await getOrCreateWeek(sb, household.id, thisWeekStart()) };
  })();
  const mon = (await listWeekMeals(psb, week.id)).find((r) => r.day === "mon")!;
  await cookDouble(psb, mon, doubleServings(3.8), null);
  await expect(dayRow(page, "mon")).toContainText("cooking double", { timeout: 5000 });

  await undo(page).click();
  await expect(page.getByTestId("week-notice")).toContainText("Monday changed since, so we left it.");
  await expect.poll(() => rowDays(email)).toEqual(["sun", "mon"]);
  await partner.context.close();
});

test("two phones, live: a night the other phone plans shows as already planned within 5 s", async ({ page, browser }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  const partner = await partnerOf(page, browser);
  await openPlan(page);
  await expect(nameOn(page, "wed")).toBeVisible();
  await addFavoriteToDay(partner.page, { day: "wed", name: soup.name });
  await expect(planned(page, "wed")).toBeVisible({ timeout: 5000 });
  await expect(night(page, "wed")).toContainText(soup.name);
  expect(await rowCount(email)).toBe(2);
  await partner.context.close();
});

test("two phones, stale: Use leaves a night the other phone filled", async ({ page, browser }) => {
  const hold = await holdRealtime(page);
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  const partner = await partnerOf(page, browser);
  await openPlan(page);
  const names = await draftNames(page);
  expect(names.wed).not.toBe(soup.name);
  await hold.start();
  await addFavoriteToDay(partner.page, { day: "wed", name: soup.name });
  await expect(nameOn(page, "wed")).toBeVisible();

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 5 dinners.");
  await expect(added(page)).toContainText("Wednesday already had one, so we left it.");
  await expect(dayRow(page, "wed")).toContainText(soup.name);
  await expect.poll(() => rowCount(email)).toBe(7);
  await partner.context.close();
});

test("an allergy is never drafted, the rest are left open, and a dinner edited to hold an allergen is left out at Use", async ({ page }) => {
  await newCountOff(page); // None: the nights the family's own cannot fill stay open
  test.slow(); // onboarding with an allergy, a new-recipe search and a write
  const hold = await holdRealtime(page);
  const allergic: PersonInput[] = FAMILY.map((p) => (p.name === "Daughter" && p.age === 4 ? { ...p, allergies: ["tree nuts"] } : p));
  const email = await createHousehold(page, "plan-allergy", allergic);
  await seedFavorites(email, [falafel, pilaf, almondCurry].map((meal) => ({ meal })));
  await page.goto("/week");
  await openPlan(page);

  await expect(page.getByText("Almond curry")).toHaveCount(0);
  await expect(page.getByText(/Almond crusted cod/i)).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(/safe|allergen|nut-free|free of/i);

  // Two favourites for seven nights: the rest are left open, and Search opens that night's search.
  const open = nights(page).filter({ hasText: "Left open · Nothing else fits without repeating." });
  await expect(open.first()).toBeVisible();
  expect(await open.count()).toBeGreaterThanOrEqual(4);
  const openDay = ((await open.first().getAttribute("data-testid")) ?? "").replace("plan-night-", "") as Day;
  await open.first().getByRole("link", { name: /^Search/ }).click();
  await expect(page).toHaveURL(new RegExp(`/week/add\\?day=${openDay}&slot=dinner$`));
  await page.goBack();
  await draftReady(page);

  // The other phone adds almonds to a drafted favourite while this phone hears nothing: Use leaves that night open.
  const names = await draftNames(page);
  const savedDay = DAYS.find((d) => names[d] === falafel.name || names[d] === pilaf.name)!;
  const edited = names[savedDay] === falafel.name ? falafel : pilaf;
  await hold.start();
  const sb = await db(email);
  const { error } = await sb
    .from("meals")
    .update({ ingredients: [...edited.ingredients, { canonical: "almonds", amount: 0.5, unit: "cup", role: "pantry" }] as never })
    .eq("name", edited.name);
  expect(error).toBeNull();
  const drafted = DAYS.filter((d) => names[d]);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText(`Added ${drafted.length - 1} ${drafted.length - 1 === 1 ? "dinner" : "dinners"}.`);
  await expect(added(page)).toContainText(`${dayName(savedDay)} was left open.`);
  expect(await rowDays(email)).not.toContain(savedDay);
  expect(await page.locator("body").innerText()).not.toMatch(/safe|allergen|nut-free|free of/i);
});

test("an allergy given and a meal deleted on the other phone mid-draft: those nights are left open", async ({ page }) => {
  const hold = await holdRealtime(page);
  await newCountOff(page);
  const { email, ids } = await nineWithSunday(page);
  await openPlan(page);
  const names = await draftNames(page);
  const falafelDay = dayOf(names, falafel.name);
  const eggDay = dayOf(names, eggScramble.name);

  await hold.start();
  const sb = await db(email);
  expect((await sb.from("people").update({ allergies: ["chickpeas"] }).eq("name", "Son")).error).toBeNull();
  expect((await sb.from("meals").delete().eq("id", ids[eggScramble.name])).error).toBeNull();

  await tapUseAndLand(page);
  const gone = DAYS.filter((d) => d === falafelDay || d === eggDay);
  await expect(added(page)).toContainText("Added 4 dinners.");
  await expect(added(page)).toContainText(`${joinDays(gone)} were left open.`);
  const days = await rowDays(email);
  expect(days).toHaveLength(5);
  expect(days).not.toContain(falafelDay);
  expect(days).not.toContain(eggDay);
});

test("a new recipe is placed, asked for once, and saved once after a failed insert", async ({ page }) => {
  test.slow();
  const calls = watchCalls(page);
  const { email } = await nineWithSunday(page);
  await startPlan(page);
  await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
  await draftReady(page);
  await expect(page.getByText(/Almond crusted cod/i)).toHaveCount(0);
  const newDay = ((await newRows(page).getAttribute("data-testid")) ?? "").replace("plan-night-", "") as Day;
  await expect(nameOn(page, newDay)).toHaveText("Lemon orzo with peas");

  // One search, and its body holds only the cuisines, how many, and what to skip; never a word about the family.
  expect(calls.newRecipes).toHaveLength(1);
  const body = JSON.parse(calls.newRecipes[0].postData() ?? "{}") as Record<string, unknown>;
  expect(Object.keys(body).every((k) => ["cuisines", "want", "exclude", "foods", "stream"].includes(k))).toBe(true);
  expect(body.want).toBe(1);
  expect(calls.drafts).toBe(0); // the search sends finished dinners

  // Reopening a draft that holds a new recipe asks for nothing new.
  await closePlan(page);
  await openPlan(page);
  await expect(page.getByText("Picked earlier today.")).toBeVisible();
  await expect(newRows(page)).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(calls.newRecipes).toHaveLength(1);
  expect(await rowCount(email)).toBe(1);

  // The week insert fails once; the second tap goes through, and the recipe is saved once.
  let failed = false;
  await page.route("**/rest/v1/week_meals*", async (route) => {
    if (!failed && route.request().method() === "POST") {
      failed = true;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) });
    }
    return route.fallback();
  });
  await tapUse(page);
  await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
  await expect(page).toHaveURL(/\/week\/plan/);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");

  const sb = await db(email);
  const { data: saved } = await sb.from("meals").select("is_favorite, total_minutes, rating, source_url").eq("source_url", ORZO);
  expect(saved).toHaveLength(1);
  expect(saved![0]).toMatchObject({ is_favorite: false, total_minutes: 25 });
  expect(Number(saved![0].rating)).toBe(4.8);
  expect(calls.newRecipes).toHaveLength(1);
  expect(calls.drafts).toBe(0);
  expect(calls.spoonacular).toEqual([]);
});

test("New recipes None: no new row and no search, and the count is remembered", async ({ page }) => {
  const calls = watchCalls(page);
  await nineWithSunday(page);
  await startPlan(page, { count: "None" });
  await draftReady(page);
  await expect(newRows(page)).toHaveCount(0);
  for (const d of DAYS.slice(1)) await expect(nameOn(page, d)).toBeVisible();

  // A reload keeps the draft; the questions still say None.
  await page.reload();
  await draftReady(page);
  await page.getByRole("button", { name: "Change answers" }).click();
  await nextButton(page).click();
  await nextButton(page).click();
  await nextButton(page).click();
  await skipKids(page);
  await expect(countRadio(page, "None")).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(1000);
  expect(calls.newRecipes).toHaveLength(0);
});

for (const status of [402, 429]) {
  test(`new recipes refused (${status}): a plain line, and every open night is drafted from the family's own list`, async ({ page }) => {
    await page.route("**/api/plan/new-recipes", (route) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: status === 402 ? "cap_reached" : "slow_down" }) }),
    );
    await nineWithSunday(page);
    await openPlan(page);
    await expect(page.getByText("No new recipe this time. These are all from your own list.")).toBeVisible();
    for (const d of DAYS.slice(1)) await expect(nameOn(page, d)).toBeVisible();
    await expect(nights(page).filter({ hasText: "Left open" })).toHaveCount(0);
    await expect(newRows(page)).toHaveCount(0);
    await expect(theUseButton(page)).toBeEnabled();
  });
}

test("a busy night gets a quick dinner, said as such", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  const { sb, household, week } = await thisWeek(email);
  await setBusyChoice(sb, household.id, week.id, "thu", "week");
  await openPlan(page);
  await expect(night(page, "thu")).toContainText("Thursday, quick");
  await expect(nameOn(page, "thu")).toHaveText(new RegExp(`^(${pilaf.name}|Slow cooker three-bean chili)$`));
  await expect(night(page, "thu")).toContainText(/25 min|Slow cooker/);
});

test("a leftovers night is taken: nothing to buy, and it is not drafted", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  const sun = (await weekRows(email)).find((r) => r.day === "sun")!;
  await cookDouble(await db(email), sun, doubleServings(3.8), "tue");
  await openPlan(page);
  await expect(night(page, "tue")).toContainText("Leftovers");
  await expect(night(page, "tue")).toContainText(/ · nothing to buy/);
  await expect(nameOn(page, "tue")).toHaveCount(0);
  await expect(planned(page, "sun")).toBeVisible();
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 5 dinners.");
  await expect.poll(() => rowCount(email)).toBe(7);
});

test("money matches the list, with estimates and no store", async ({ page }) => {
  test.slow();
  await newCountOff(page);
  // Six favourites for the six open nights, so the second draft holds the same dinners as the first.
  const email = await createHousehold(page, "plan-money");
  const six = PLAN_MEALS.filter((m) => m.id !== "chili" && m.id !== "soup");
  await seedFavorites(email, six.map((meal) => ({ meal })));
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  // Price the drafted dinners once the way /list does (estimates are saved), then take them off again.
  await openPlan(page);
  const first = Object.values(await draftNames(page)).sort();
  expect(first).toHaveLength(6);
  await tapUseAndLand(page);
  await listPriced(page);
  await page.goto("/week");
  await undo(page).click();
  await expect(added(page)).toHaveCount(0);

  await openPlan(page);
  expect(Object.values(await draftNames(page)).sort()).toEqual(first);
  await expect(page.getByText(/priced yet, so this is a little low/)).toHaveCount(0);
  await expect(nights(page).filter({ hasText: "Not priced yet" })).toHaveCount(0);
  const draftCents = await cents(page.getByTestId("plan-total"));
  expect(draftCents).toBeGreaterThan(0);
  await tapUseAndLand(page);
  await openList(page);
  await expect.poll(async () => cents(listTotal(page)), { timeout: 10_000 }).toBe(draftCents);
});

/**
 * The draft looks up prices only for the dinners it drafts, so the budget pass can only trade to a dinner whose foods
 * were looked up before. The egg scramble's are, here: it was on the list once (Monday), then taken off.
 */
async function primeEggPrices(page: Page, email: string) {
  await addFavoriteToDay(page, { day: "mon", name: eggScramble.name });
  await listPriced(page);
  await expect(page.getByTestId("list-row").filter({ hasText: "milk" }).first()).toBeVisible();
  const { sb, week } = await thisWeek(email);
  await setWeekMeal(sb, week.id, "mon", "dinner", null);
}

test("money with a store: the budget pass swaps Monday once, said in words, and the list agrees", async ({ page, browser }) => {
  test.slow();
  await newCountOff(page);
  const calls = watchCalls(page);
  const email = await createHousehold(page, "plan-budget");
  await chooseStore(page);
  await budgetOf(page, 5, 0);
  await seedFavorites(email, [chickenBake, eggScramble].map((meal) => ({ meal })));
  for (const d of DAYS.filter((x) => x !== "mon")) await seedDinnerOnDay(email, d, { name: `Planned by hand ${d}` });
  await primeEggPrices(page, email);
  calls.kroger = 0;
  const partner = await partnerOf(page, browser);

  const held = gate();
  let seenBake = false;
  await page.route("**/api/kroger/match", async (route) => {
    if (!seenBake) await held.opened;
    await route.continue().catch(() => undefined);
  });
  await page.goto("/week");
  await startPlan(page);
  await expect(nameOn(page, "mon")).toHaveText(chickenBake.name);
  seenBake = true;
  held.open();
  await expect(page.getByTestId("plan-budget-swap")).toHaveText("Swapped Monday for a cheaper dinner to stay on budget.", { timeout: 10_000 });
  await expect(nameOn(page, "mon")).toHaveText(eggScramble.name);

  // A second price landing (the other phone adds a staple; realtime reloads the list): no second swap.
  const psb = await db(partner.email);
  const household = (await getMyHousehold(psb))!;
  await saveStaple(psb, household.id, { canonical: "honey", amount: 1, unit: "each", role: "pantry", active: true });
  await page.waitForTimeout(5000);
  await expect(page.getByTestId("plan-budget-swap")).toHaveText("Swapped Monday for a cheaper dinner to stay on budget.");
  await expect(nameOn(page, "mon")).toHaveText(eggScramble.name);
  for (const d of DAYS.filter((x) => x !== "mon")) await expect(night(page, d)).toContainText(`Planned by hand ${d}`);
  await expect(page.getByText("Getting Fred Meyer prices…")).toHaveCount(0);
  expect(calls.kroger).toBeLessThanOrEqual(2);

  const draftCents = await cents(page.getByTestId("plan-total"));
  await tapUseAndLand(page);
  await openList(page);
  await expect.poll(async () => cents(listTotal(page)), { timeout: 10_000 }).toBe(draftCents);
  await partner.context.close();
});

test("money with a store: Try another before prices land means no budget swap", async ({ page }) => {
  await newCountOff(page);
  const email = await createHousehold(page, "plan-budget-try");
  await chooseStore(page);
  await budgetOf(page, 5, 0);
  await seedFavorites(email, [chickenBake, eggScramble].map((meal) => ({ meal })));
  for (const d of DAYS.filter((x) => x !== "mon")) await seedDinnerOnDay(email, d, { name: `Planned by hand ${d}` });
  await primeEggPrices(page, email);

  const held = gate();
  await page.route("**/api/kroger/match", async (route) => {
    await held.opened;
    await route.continue().catch(() => undefined);
  });
  await page.goto("/week");
  await startPlan(page);
  await expect(nameOn(page, "mon")).toHaveText(chickenBake.name);
  await tryAnother(page, "mon").click();
  await expect(nameOn(page, "mon")).toHaveText(eggScramble.name);
  held.open();
  await expect(page.getByText("Getting Fred Meyer prices…")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("plan-budget-swap")).toHaveText("");
  await expect(nameOn(page, "mon")).toHaveText(eggScramble.name);
});

test("A regular: the switch keeps its place across a reload, and a failed save snaps back and says so", async ({ page }) => {
  const email = await createHousehold(page, "plan-regular");
  const ids = await seedFavorites(email, [ratatouille].map((meal) => ({ meal })));
  await addFavoriteToDay(page, { day: "sun", name: ratatouille.name });
  const sheetOpen = async () => {
    await dayRow(page, "sun").getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    return page.getByRole("switch", { name: "A regular" });
  };
  let sw = await sheetOpen();
  await expect(sw).not.toBeChecked();
  const saved = page.waitForResponse((r) => r.url().includes("/rest/v1/meals") && r.request().method() === "PATCH");
  await sw.click();
  expect((await saved).ok()).toBe(true);
  await expect(sw).toBeChecked();
  await page.reload();
  sw = await sheetOpen();
  await expect(sw).toBeChecked();
  const { data } = await (await db(email)).from("meals").select("is_regular").eq("id", ids[ratatouille.name]).single();
  expect(data?.is_regular).toBe(true);

  // The save fails: it snaps back and the failure is said.
  await page.route("**/rest/v1/meals*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) })
      : route.fallback(),
  );
  await sw.click();
  await expect(page.getByRole("dialog").getByText("That didn’t save. Try again.")).toBeVisible();
  await expect(sw).toBeChecked();
});

test("a household with no dinners of its own: a new recipe on every night, and Use this week adds them all", async ({ page }) => {
  test.slow();
  const calls = watchCalls(page);
  const email = await createHousehold(page, "plan-empty");
  await page.goto("/week/plan");
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await nextButton(page).click();
  await nextButton(page).click();
  await askNight(page, "fri", "Off").click();
  await nextButton(page).click();
  await skipKids(page);
  await expect(page.getByText(/we’ll suggest a recipe for every night/)).toBeVisible();
  await expect(countRadio(page, "None")).toHaveCount(0);
  await planButton(page).click();

  await expect(newRows(page)).toHaveCount(6, { timeout: 30_000 });
  await draftReady(page);
  await expect(night(page, "fri")).toContainText("You left this night open.");
  const names = Object.values(await draftNames(page));
  expect(new Set(names).size).toBe(6);
  await expect(page.getByRole("button", { name: "Look again" })).toHaveCount(0);
  expect(calls.newRecipes).toHaveLength(1);
  expect(JSON.parse(calls.newRecipes[0].postData() ?? "{}")).toMatchObject({ want: 6 });

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  expect(await rowDays(email)).not.toContain("fri");
});

test("few dinners of its own: those are planned, and new recipes take the other nights", async ({ page }) => {
  test.slow();
  const allergic: PersonInput[] = FAMILY.map((p) => (p.name === "Daughter" && p.age === 4 ? { ...p, allergies: ["tree nuts"] } : p));
  const email = await createHousehold(page, "plan-few", allergic);
  await seedFavorites(email, [ratatouille, falafel].map((meal) => ({ meal })));
  await page.goto("/week");
  await startPlan(page);
  await expect(newRows(page)).toHaveCount(5, { timeout: 30_000 });
  await draftReady(page);
  const names = Object.values(await draftNames(page));
  expect(names).toEqual(expect.arrayContaining([ratatouille.name, falafel.name]));
  await expect(page.getByText(/Almond crusted cod/i)).toHaveCount(0);
  await expect(nights(page).filter({ hasText: "Left open" })).toHaveCount(0);
});

test("nothing found: it says so, and Look again fills the week", async ({ page }) => {
  test.slow();
  await createHousehold(page, "plan-again");
  await page.route("**/api/plan/new-recipes", (route) =>
    route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "search_failed" }) }),
  );
  await page.goto("/week/plan");
  await answerPlan(page);
  await expect(page.getByText("We couldn’t find dinners for your week just now.")).toBeVisible({ timeout: 15_000 });
  await expect(theUseButton(page)).toBeDisabled();
  await page.unroute("**/api/plan/new-recipes");
  await page.getByRole("button", { name: "Look again" }).click();
  await expect(newRows(page)).toHaveCount(7, { timeout: 30_000 });
  await expect(theUseButton(page)).toBeEnabled();
});

test("nights still open after a search: Look again scrolls clear of the bar at 360 px", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "plan-short");
  await seedFavorites(email, [ratatouille].map((meal) => ({ meal })));
  await page.route("**/api/plan/new-recipes", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ options: [] }) }),
  );
  await page.goto("/week/plan");
  await answerPlan(page);
  await expect(page.getByText("We didn’t find a dinner for every night.")).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const button = (await page.getByRole("button", { name: "Look again" }).boundingBox())!;
  const bar = (await page.getByTestId("plan-total").locator("xpath=ancestor::div[contains(@class,'bk-bar')]").boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
});

test("offline after opening: Use this week is off, and the draft keeps", async ({ page, context }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await context.setOffline(true);
  await expect(theUseButton(page)).toBeDisabled();
  await expect(page.getByText("You’re offline. Your draft will keep until you’re back.")).toBeVisible();
  await context.setOffline(false);
  await expect(theUseButton(page)).toBeEnabled();
  expect(await rowCount(email)).toBe(1);
});

test("opened offline: a tap never reaches the screen; the offline line shows when the signal drops after the page loads", async ({ page, context, browserName }) => {
  await newCountOff(page);
  await nineWithSunday(page);
  await page.goto("/week");
  await expect(page.getByTestId("plan-week")).toBeVisible();
  await page.waitForLoadState("networkidle");

  // What a phone shows when the tap itself is offline: the screen is server-rendered, so it never opens. WebKit
  // stays on This week; Chromium shows its own offline page. The installed app's worker would send it to the list.
  await context.setOffline(true);
  await page.getByTestId("plan-week").click();
  await page.waitForTimeout(2000);
  if (browserName === "webkit") await expect(page).toHaveURL(/\/week$/);
  else expect(page.url()).not.toMatch(/\/week\/plan/);
  await expect(page.getByText("You’re offline. Plan my week needs a connection.")).toHaveCount(0);

  // Where the sentence is reached: the page has loaded, then the signal drops before the week comes back.
  await context.setOffline(false);
  await page.route("**/rest/v1/**", (route) => route.abort("internetdisconnected"));
  await page.goto("/week/plan", { waitUntil: "load" });
  await context.setOffline(true);
  await expect(page.getByText("You’re offline. Plan my week needs a connection.")).toBeVisible({ timeout: 15_000 });
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  // Back online: the week is read again on its own, or Try again reads it.
  await page.unroute("**/rest/v1/**");
  await context.setOffline(false);
  await expect(nextButton(page).or(retry).first()).toBeVisible({ timeout: 10_000 });
  if (await retry.isVisible()) await retry.click();
  await answerPlan(page);
  await draftReady(page);
  for (const d of DAYS.slice(1)) await expect(nameOn(page, d)).toBeVisible();
});

test("slow phone: with nine favorites, the first draft row shows within 3 s at 6x CPU throttling", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "CPU throttling needs Chromium's CDP");
  await newCountOff(page);
  await nineWithSunday(page);
  await page.goto("/week");
  await page.waitForLoadState("networkidle");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.goto("/week/plan", { waitUntil: "commit" });
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await nextButton(page).click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await nextButton(page).click();
  await expect(onQuestion.nights(page)).toBeVisible();
  await nextButton(page).click();
  await skipKids(page);
  const t0 = Date.now();
  await planButton(page).click();
  await expect(nameOn(page, "mon")).toBeVisible({ timeout: 10_000 });
  const ms = Date.now() - t0;
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  testInfo.annotations.push({ type: "throttled-draft-ms", description: String(ms) });
  console.log(`[${testInfo.project.name}] first draft row at 6x throttling: ${ms} ms`);
  expect(ms).toBeLessThan(3000);
});

for (const look of ["light", "dark"] as const) {
  test(`plan my week at 360 px (${look}): big enough controls, nothing sideways, screenshots`, async ({ page }, testInfo) => {
    test.slow();
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    await setLook(page, look);
    await page.setViewportSize({ width: 360, height: 780 });
    await nineWithSunday(page);
    await openPlan(page);
    await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByText("Getting Fred Meyer prices…")).toHaveCount(0);

    await expectBig([tryAnother(page, "mon"), page.getByRole("button", { name: "Change answers" }), theUseButton(page)]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `${shots}/plan-draft-${look}.png`, fullPage: true });

    await whyButton(page, "mon").click();
    await expect(whySheet(page)).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `${shots}/plan-why-${look}.png` });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The review's cases beyond the brief (final-findings.md), and the notes from Tasks 9 to 11

test("reduced motion: the draft and the Why sheet pass the layout audit", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await newCountOff(page);
  await nineWithSunday(page);
  await openPlan(page);
  await settled(page);
  expect((await audit(page)).map((p) => `${p.what}: ${p.detail}`)).toEqual([]);
  await whyButton(page, "tue").click();
  await expect(whySheet(page)).toBeVisible();
  await settled(page);
  expect(await dialogProblems(page)).toEqual([]);
});

test("the Why sheet: words only, Try another and Leave this night open, and it never reopens by itself", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await expect(underUse(page)).toHaveText("Adds 6 dinners. You can change any of them after.");

  const tue = await nameOn(page, "tue").innerText();
  await whyButton(page, "tue").click();
  await expect(whySheet(page)).toBeVisible();
  await expect(whySheet(page)).toContainText(tue);
  await expect(whySheet(page)).toContainText("For it");
  // No points and no scores: the only numbers are dollars and minutes.
  const text = (await whySheet(page).innerText()).replace(/\$[\d,.]+/g, "").replace(/\d+\s*(hr|min)\b/g, "");
  expect(text).not.toMatch(/\d/);
  await whySheet(page).getByRole("button", { name: "Try another" }).click();
  await expect(whySheet(page)).toHaveCount(0);
  await expect(nameOn(page, "tue")).not.toHaveText(tue);

  await whyButton(page, "wed").click();
  await whySheet(page).getByRole("button", { name: "Leave this night open" }).click();
  await expect(whySheet(page)).toHaveCount(0);
  await expect(night(page, "wed")).toContainText("Left open · You left this night open.");
  await expect(underUse(page)).toHaveText("Adds 5 dinners. You can change any of them after.");
  await page.waitForTimeout(1000);
  await expect(whySheet(page)).toHaveCount(0);
  expect(await rowCount(email)).toBe(1);
});

test("a restored draft: no write on leave open, or new answers; an allergy given since drops its dinner; yesterday's draft is gone", async ({ page }) => {
  test.slow();
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  const names = await draftNames(page);
  dayOf(names, falafel.name);

  await whyButton(page, "mon").click();
  await whySheet(page).getByRole("button", { name: "Leave this night open" }).click();
  await expect(night(page, "mon")).toContainText("Left open");
  expect(await rowCount(email)).toBe(1);

  await closePlan(page);
  const sb = await db(email);
  expect((await sb.from("people").update({ allergies: ["chickpeas"] }).eq("name", "Son")).error).toBeNull();
  await openPlan(page);
  await expect(page.getByText("Picked earlier today.")).toBeVisible();
  await expect(page.getByText(falafel.name)).toHaveCount(0);
  // New answers make a new draft: Monday, left open in the old one, has a dinner again.
  await page.getByRole("button", { name: "Change answers" }).click();
  await answerFromTheStart(page);
  await expect(page.getByText("Picked earlier today.")).toHaveCount(0);
  await expect(nameOn(page, "mon")).toBeVisible();
  await expect(page.getByText(falafel.name)).toHaveCount(0);
  expect(await rowCount(email)).toBe(1);

  // A day later the stored draft is dropped.
  await closePlan(page);
  await page.clock.setFixedTime(noonOn("mon"));
  await page.goto("/week");
  await openPlan(page);
  await expect(page.getByText("Picked earlier today.")).toHaveCount(0);
  expect(await rowCount(email)).toBe(1);
});

test("a double tap on Use this week writes once", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await expect(theUseButton(page)).toBeEnabled();
  await theUseButton(page).evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(page).toHaveURL(/\/week$/);
  await expect(added(page)).toContainText("Added 6 dinners.");
  await expect.poll(() => rowCount(email)).toBe(7);
  await page.waitForTimeout(1000);
  expect(await rowCount(email)).toBe(7);
});

test("a lost answer: the retry adds nothing twice, says the nights already had these dinners, and offers no Undo", async ({ page }) => {
  // This phone hears nothing live, so its draft still holds the nights when it tries again.
  const hold = await holdRealtime(page);
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await hold.start();
  let lost = false;
  await page.route("**/rest/v1/week_meals*", async (route) => {
    if (!lost && route.request().method() === "POST") {
      lost = true;
      await route.fetch(); // it reaches the database
      return route.abort("failed"); // and the answer never comes back
    }
    return route.fallback();
  });
  await tapUse(page);
  await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
  await expect.poll(() => rowCount(email)).toBe(7);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Nothing was added.");
  await expect(added(page)).toContainText("Monday, Tuesday, Wednesday, Thursday, Friday and Saturday already had these dinners, so we left them.");
  await expect(undo(page)).toHaveCount(0);
  expect(await rowCount(email)).toBe(7);
});

test("a lost answer heard live: every night shows as planned, Use is off, and no stale error stays", async ({ page }) => {
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  let lost = false;
  await page.route("**/rest/v1/week_meals*", async (route) => {
    if (!lost && route.request().method() === "POST") {
      lost = true;
      await route.fetch();
      return route.abort("failed");
    }
    return route.fallback();
  });
  await tapUse(page);
  await expect.poll(() => rowCount(email)).toBe(7);
  for (const d of DAYS.slice(1)) await expect(planned(page, d)).toBeVisible({ timeout: 10_000 });
  await expect(theUseButton(page)).toBeDisabled();
  await expect(underUse(page)).toHaveText("Nothing to add yet.");
  await expect(page.getByText("That didn’t save. Try again.")).toHaveCount(0);
});

test("a new recipe that does not save: the others go in and are said, the night is named, a retry adds it, and Undo takes all", async ({ page }) => {
  test.slow();
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
  const newDay = ((await newRows(page).getAttribute("data-testid")) ?? "").replace("plan-night-", "") as Day;
  let failed = false;
  await page.route("**/rest/v1/meals*", async (route) => {
    if (!failed && route.request().method() === "POST") {
      failed = true;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) });
    }
    return route.fallback();
  });
  await tapUse(page);
  await expect(page.getByTestId("plan-added-so-far")).toContainText("Added 5 dinners.");
  await expect(page.getByText(`${dayName(newDay)} didn’t save. Try again.`)).toBeVisible();
  await expect(page).toHaveURL(/\/week\/plan/);
  await expect.poll(() => rowCount(email)).toBe(6);
  for (const d of DAYS.slice(1).filter((x) => x !== newDay)) await expect(planned(page, d)).toBeVisible();
  await expect(underUse(page)).toHaveText("Adds 1 dinner. You can change it after.");

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  expect(await rowCount(email)).toBe(7);
  const { data } = await (await db(email)).from("meals").select("id").eq("source_url", ORZO);
  expect(data).toHaveLength(1);
  await undo(page).click();
  await expect(added(page)).toHaveCount(0);
  await expect.poll(() => rowDays(email)).toEqual(["sun"]);
});

test("after a part save, leaving the failed night open clears the error and stops Use; This week has the Added line and Undo", async ({ page }) => {
  test.slow();
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
  const newDay = ((await newRows(page).getAttribute("data-testid")) ?? "").replace("plan-night-", "") as Day;
  await page.route("**/rest/v1/meals*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) })
      : route.fallback(),
  );
  await tapUse(page);
  await expect(page.getByText(`${dayName(newDay)} didn’t save. Try again.`)).toBeVisible();
  await whyButton(page, newDay).click();
  await whySheet(page).getByRole("button", { name: "Leave this night open" }).click();
  await expect(page.getByText(`${dayName(newDay)} didn’t save. Try again.`)).toHaveCount(0);
  await expect(theUseButton(page)).toBeDisabled();
  await expect(underUse(page)).toHaveText("Nothing to add yet.");

  await closePlan(page);
  await expect(added(page)).toContainText("Added 5 dinners.");
  await expect(undo(page)).toBeVisible();
  expect(await rowCount(email)).toBe(6);
});

test("a failed save with only skipped nights: they show as planned, and the use line counts what is left", async ({ page }) => {
  const hold = await holdRealtime(page);
  const email = await createHousehold(page, "plan-skipped");
  const ids = await seedFavorites(email, [falafel, pilaf].map((meal) => ({ meal })));
  for (const d of ["tue", "wed", "thu", "fri", "sat"] as Day[]) await seedDinnerOnDay(email, d, { name: `Planned by hand ${d}` });
  await page.goto("/week");
  await openPlan(page);
  await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
  const names = await draftNames(page);
  const newDay = DAYS.find((d) => names[d] === "Lemon orzo with peas")!;
  const savedDay = DAYS.find((d) => d !== newDay && (names[d] === falafel.name || names[d] === pilaf.name))!;
  expect(savedDay).toBeTruthy();

  await hold.start();
  const { sb, week } = await thisWeek(email);
  const other = names[savedDay] === falafel.name ? ids[pilaf.name] : ids[falafel.name];
  await setWeekMeal(sb, week.id, savedDay, "dinner", other);
  await page.route("**/rest/v1/meals*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) })
      : route.fallback(),
  );
  await tapUse(page);
  await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
  await expect(planned(page, savedDay)).toBeVisible();
  await expect(nameOn(page, newDay)).toBeVisible();
  await expect(underUse(page)).toHaveText("Adds 1 dinner. You can change it after.");
  expect(await rowCount(email)).toBe(6);
});

test("same dinner on another night, and on the same night: Use leaves them, and Undo never touches them", async ({ page }) => {
  const hold = await holdRealtime(page);
  await newCountOff(page);
  const { email, ids } = await nineWithSunday(page);
  await openPlan(page);
  const names = await draftNames(page);
  const eggDay = dayOf(names, eggScramble.name);
  const curryDay = dayOf(names, almondCurry.name);
  const otherDay = DAYS.slice(1).find((d) => d !== eggDay && d !== curryDay)!;

  await hold.start();
  const { sb, week } = await thisWeek(email);
  await setWeekMeal(sb, week.id, curryDay, "dinner", ids[almondCurry.name]); // the same dinner on its own night
  await setWeekMeal(sb, week.id, otherDay, "dinner", ids[eggScramble.name]); // a drafted dinner on another night

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 3 dinners.");
  await expect(added(page)).toContainText(`${dayName(otherDay)} already had one, so we left it.`);
  await expect(added(page)).toContainText(`${dayName(curryDay)} already had this dinner, so we left it.`);
  await expect(added(page)).toContainText(`${dayName(eggDay)} was left open.`);
  expect(await rowDays(email)).not.toContain(eggDay);

  await undo(page).click();
  await expect(added(page)).toHaveCount(0);
  const left = await weekRows(email);
  expect(left.map((r) => r.day).sort()).toEqual(["sun", curryDay, otherDay].sort());
  expect(left.find((r) => r.day === curryDay)?.meal_id).toBe(ids[almondCurry.name]);
});

test("the Added line: it stays when you come back, an Undo that fails part way keeps it past the minute, and an old one is gone", async ({ page }) => {
  test.slow();
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await openPlan(page);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  await openList(page);
  await page.goto("/week");
  await expect(added(page)).toContainText("Added 6 dinners.");

  let failedOnce = false;
  await page.route("**/rest/v1/week_meals*", (route) => {
    if (!failedOnce && route.request().method() === "DELETE") {
      failedOnce = true;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) });
    }
    return route.fallback();
  });
  await undo(page).click();
  await expect(added(page)).toContainText("Took out Tuesday, Wednesday, Thursday, Friday and Saturday.");
  await expect(added(page)).toContainText("Monday may still be planned. Try Undo again.");
  await expect(undo(page)).toBeVisible();
  await expect.poll(() => rowDays(email)).toEqual(["sun", "mon"]);
  // Past the minute, the line stays while its error shows.
  await page.waitForTimeout(61_000);
  await expect(added(page)).toContainText("Monday may still be planned. Try Undo again.");
  await undo(page).click();
  await expect(added(page)).toHaveCount(0);
  await expect.poll(() => rowDays(email)).toEqual(["sun"]);

  // A note more than a minute old is not said.
  await openPlan(page);
  await tapUseAndLand(page);
  await expect(added(page)).toBeVisible();
  await page.clock.setFixedTime(noonOn("sun", 5 * 60_000));
  await page.reload();
  await expect(dayRow(page, "mon")).not.toContainText("Add a dinner");
  await expect(added(page)).toHaveCount(0);
});

test("past midnight with the draft open: Use writes nothing for the night gone by", async ({ page }) => {
  await newCountOff(page);
  const email = await createHousehold(page, "plan-midnight");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await page.goto("/week");
  await openPlan(page);
  await expect(nameOn(page, "sun")).toBeVisible();
  await page.clock.setFixedTime(noonOn("mon"));
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  expect(await rowDays(email)).toEqual(["mon", "tue", "wed", "thu", "fri", "sat"]);
});

test("Mom: at most one night without a swap while there are other choices, and a swap is named", async ({ page }) => {
  await newCountOff(page);
  const email = await createHousehold(page, "plan-mom");
  const meat = (id: string, name: string, lines: [string, number, string, "meat" | "produce" | "pantry"][]): Meal => ({
    id, name, baseServings: 4, vegSwap: null, everyoneVegetarian: false, isFavorite: true,
    ingredients: lines.map(([canonical, amount, unit, role]) => ({ canonical, amount, unit, role })),
  });
  await seedFavorites(email, [
    ...PLAN_MEALS.map((meal) => ({ meal })),
    { meal: meat("beef", "Beef stew", [["beef chuck", 2, "lb", "meat"], ["carrot", 3, "each", "produce"], ["potato", 4, "each", "produce"]]) },
    { meal: meat("pork", "Pork chops", [["pork chops", 4, "each", "meat"], ["green beans", 1, "lb", "produce"], ["rice", 1, "cup", "pantry"]]) },
    { meal: meat("steak", "Steak salad", [["flank steak", 1, "lb", "meat"], ["romaine", 1, "each", "produce"], ["croutons", 1, "cup", "pantry"]]) },
  ]);
  await page.goto("/week");
  await openPlan(page);
  expect(await nights(page).filter({ hasText: "Mom has no swap saved" }).count()).toBeLessThanOrEqual(1);
  await expect(nights(page).filter({ hasText: /Mom: (black|kidney) beans instead/ }).first()).toBeVisible();
  const names = await draftNames(page);
  if (Object.values(names).includes(chickenBake.name)) {
    await expect(night(page, dayOf(names, chickenBake.name))).toContainText("Mom: black beans instead");
  }
});

test("a regular had last week is drafted, once; a dinner that is not a regular, had nine days ago, is not", async ({ page }) => {
  await newCountOff(page);
  const email = await createHousehold(page, "plan-rested");
  const ids = await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal, regular: meal.id === "chili" })));
  const sb = await db(email);
  const household = (await getMyHousehold(sb))!;
  const had = async (mealId: string, date: string) => {
    const week = await getOrCreateWeek(sb, household.id, weekStartFor(new Date(`${date}T12:00:00Z`), "sun", household.time_zone));
    await setWeekMeal(sb, week.id, DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()], "dinner", mealId);
  };
  await had(ids["Slow cooker three-bean chili"], addDays(thisWeekStart(), -4));
  await had(ids[soup.name], addDays(thisWeekStart(), -9));
  await page.goto("/week");
  await openPlan(page);
  await expect(nights(page).filter({ hasText: "Slow cooker three-bean chili" })).toHaveCount(1);
  await expect(page.getByText(soup.name)).toHaveCount(0);
});

test("planned on a Thursday: the nights gone by are never drafted or written, and the entry counts from today", async ({ page }) => {
  await newCountOff(page);
  await page.clock.setFixedTime(noonOn("thu"));
  const email = await createHousehold(page, "plan-thursday");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await page.goto("/week");
  await expect(page.getByTestId("plan-week")).toBeVisible();
  await openPlan(page);
  for (const d of ["sun", "mon", "tue", "wed"] as Day[]) {
    await expect(night(page, d)).toHaveCount(0);
  }
  for (const d of ["thu", "fri", "sat"] as Day[]) await expect(nameOn(page, d)).toBeVisible();
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 3 dinners.");
  expect(await rowDays(email)).toEqual(["thu", "fri", "sat"]);
  // Every night from today on is filled: the way in goes.
  await expect(page.getByTestId("plan-week")).toHaveCount(0);
});

test("money with a store, Prefer organic on, and a doubled night with its leftovers night: the draft total is the list total", async ({ page }) => {
  test.slow();
  await newCountOff(page);
  const email = await createHousehold(page, "plan-organic");
  await chooseStore(page);
  await openHousehold(page);
  const organic = page.getByRole("region", { name: "Where things come from" }).getByRole("switch", { name: "Prefer organic" });
  const savedOrganic = page.waitForResponse((r) => r.url().includes("/rest/v1/households") && r.request().method() === "PATCH");
  await organic.setChecked(true);
  expect((await savedOrganic).ok()).toBe(true);
  const spinachEggs: Meal = {
    id: "spinach-eggs", name: "Spinach and eggs", baseServings: 4, vegSwap: null, everyoneVegetarian: false, isFavorite: true,
    ingredients: [
      { canonical: "eggs", amount: 8, unit: "each", role: "dairy" },
      { canonical: "baby spinach", amount: 5, unit: "oz", role: "produce" },
    ],
  };
  await seedFavorites(email, [chickenBake, eggScramble, spinachEggs].map((meal) => ({ meal })));
  await addFavoriteToDay(page, { day: "sun", name: chickenBake.name });
  const sun = (await weekRows(email)).find((r) => r.day === "sun")!;
  await cookDouble(await db(email), sun, doubleServings(3.8), "mon");

  await openPlan(page);
  await expect(night(page, "mon")).toContainText("Leftovers");
  await expect(page.getByText("Getting Fred Meyer prices…")).toHaveCount(0, { timeout: 10_000 });
  const draftCents = await cents(page.getByTestId("plan-total"));
  expect(draftCents).toBeGreaterThan(0);
  await tapUseAndLand(page);
  await openList(page);
  await expect(page.getByTestId("organic-tag").first()).toBeVisible();
  await expect.poll(async () => cents(listTotal(page)), { timeout: 10_000 }).toBe(draftCents);
});

test("finding something new: Use waits, after 12 s the saved picks stand, and the late answer changes nothing", async ({ page }) => {
  const { email } = await nineWithSunday(page);
  const held = gate();
  await page.route("**/api/plan/new-recipes", async (route) => {
    await held.opened;
    await route.continue().catch(() => undefined);
  });
  await startPlan(page);
  await expect(finding(page).first()).toBeVisible();
  await expect(theUseButton(page)).toBeDisabled();
  await expect(underUse(page)).toHaveText("Finding something new…");

  await page.clock.setFixedTime(noonOn("sun", 13_000));
  await expect(finding(page)).toHaveCount(0, { timeout: 5000 });
  await expect(theUseButton(page)).toBeEnabled();
  const names = await draftNames(page);
  for (const d of DAYS.slice(1)) expect(names[d]).toBeTruthy();

  held.open();
  await page.waitForTimeout(2500);
  expect(await draftNames(page)).toEqual(names);
  await expect(newRows(page)).toHaveCount(0);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 6 dinners.");
  expect(await rowCount(email)).toBe(7);
});

test("sign out removes the draft and the new-recipes count from this phone", async ({ page }) => {
  await nineWithSunday(page);
  await openPlan(page);
  const keys = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("plan:") || k.startsWith("basket:plan-")));
  await expect.poll(keys).toHaveLength(2);
  await openHousehold(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await keys()).toEqual([]);
});

test("a list that fails to load with nothing saved shows the error with Try again, not a skeleton for ever", async ({ page }) => {
  await newCountOff(page);
  await nineWithSunday(page);
  // The abort goes in first, so a late reload on the live /week page cannot save the list again. The saved list is cleared by
  // an init script, at the start of the /week/plan document itself, so nothing can put it back between the clearing and the load.
  await page.route("**/rest/v1/staples*", (route) => route.abort("failed"));
  await page.addInitScript(() => {
    for (const k of Object.keys(localStorage)) if (!k.startsWith("sb-") && k !== "basket:plan-new-count") localStorage.removeItem(k);
  });
  await page.goto("/week/plan");
  await answerPlan(page); // the questions need no list; the draft does
  await expect(page.getByText("Couldn’t load this week.")).toBeVisible({ timeout: 15_000 });
  await page.unroute("**/rest/v1/staples*");
  await page.getByRole("button", { name: "Try again" }).click();
  await draftReady(page);
  for (const d of DAYS.slice(1)) await expect(nameOn(page, d)).toBeVisible();
});

test("a realtime reload while finding: the night planned elsewhere shows, and the new recipe still lands", async ({ page }) => {
  const { email, ids } = await nineWithSunday(page);
  const held = gate();
  await page.route("**/api/plan/new-recipes", async (route) => {
    await held.opened;
    await route.continue().catch(() => undefined);
  });
  await startPlan(page);
  await expect(finding(page).first()).toBeVisible();
  const { sb, week } = await thisWeek(email);
  await setWeekMeal(sb, week.id, "sat", "dinner", ids[soup.name]);
  await expect(planned(page, "sat")).toBeVisible({ timeout: 5000 });
  held.open();
  await expect(newRows(page)).toHaveCount(1, { timeout: 10_000 });
  await expect(night(page, "sat")).toContainText(soup.name);
  await expect(finding(page)).toHaveCount(0);
  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 5 dinners.");
  expect(await rowCount(email)).toBe(7);
});

test("a failed price lookup: asked once, the draft still stands, and Use works", async ({ page }) => {
  await newCountOff(page);
  const calls = watchCalls(page);
  const email = await createHousehold(page, "plan-price-fail");
  await chooseStore(page);
  await seedFavorites(email, [chickenBake, eggScramble].map((meal) => ({ meal })));
  await page.route("**/api/kroger/match", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto("/week");
  await openPlan(page);
  await expect(page.getByText("Getting Fred Meyer prices…")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(calls.kroger).toBe(1);
  await expect(page.getByTestId("plan-name").first()).toBeVisible();
  await tapUseAndLand(page);
  await expect(added(page)).toContainText(/Added \d dinners?\./);
});

// ---------------------------------------------------------------------------------------------------------------
// The questions

const foodBox = (page: Page) => page.getByRole("textbox", { name: "Add foods" });
const chips = (page: Page) => page.getByRole("list", { name: "What you have" }).getByRole("listitem");
const askNight = (page: Page, day: Day, label: "Cook" | "Quick" | "Off") =>
  page.getByRole("radiogroup", { name: dayName(day) }).getByRole("radio", { name: label });

test("the questions: foods, nights and the kind of week shape the draft, and what is there stays off the list", async ({ page }) => {
  test.slow();
  await newCountOff(page);
  const { email } = await nineWithSunday(page);
  await page.getByTestId("plan-week").click();
  await expect(page.getByText("Question 1 of 5")).toBeVisible();
  await toFoods(page);
  await expect(page.getByText("Question 2 of 5")).toBeVisible();

  // Several at once; the last ones, typed and not added, go in with Next.
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await foodBox(page).fill("kidney beans, quinoa and eggs");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(chips(page)).toHaveCount(3);
  await expect(foodBox(page)).toHaveValue("");
  await expect(page.getByText(/^\d of your dinners use these$/)).toBeVisible();
  await foodBox(page).fill("dragonfruit");
  await nextButton(page).click();

  await expect(onQuestion.nights(page)).toBeVisible();
  await expect(page.getByTestId("plan-ask-sun")).toHaveCount(0);
  await expect(page.getByText(/^Sunday already has a dinner\./)).toBeVisible();
  for (const d of DAYS.slice(1)) await expect(askNight(page, d, "Cook")).toHaveAttribute("aria-checked", "true");
  await askNight(page, "tue", "Quick").click();
  await askNight(page, "fri", "Off").click();
  await nextButton(page).click();
  await skipKids(page);

  await expect(page.getByRole("radio", { name: "As little as possible" })).toBeChecked();
  await expect(page.getByText("5 dinners, around the 4 foods you have")).toBeVisible();
  await planButton(page).click();

  await draftReady(page);
  await expect(page.getByText("Uses 3 of the 4 foods you have. Not used: dragonfruit.")).toBeVisible();
  await expect(night(page, "tue")).toContainText("Tuesday, quick");
  await expect(night(page, "fri")).toContainText("Left open · You left this night open.");
  await expect(nights(page).filter({ hasText: /Uses your/ }).first()).toBeVisible();
  expect(await rowCount(email)).toBe(1);

  await tapUseAndLand(page);
  await expect(added(page)).toContainText("Added 5 dinners.");
  expect(await rowDays(email)).not.toContain("fri");
  // The busy nights the household saved are not touched by an answer.
  const { sb, week } = await thisWeek(email);
  const { data } = await sb.from("week_use_up").select("food").eq("week_id", week.id);
  expect((data ?? []).map((r) => r.food).sort()).toEqual(["dragonfruit", "eggs", "kidney beans", "quinoa"]);
});

test("the phone's back goes one question back, answers kept; every night off cannot be planned", async ({ page }) => {
  await newCountOff(page);
  await nineWithSunday(page);
  await page.getByTestId("plan-week").click();
  await toFoods(page);
  await nextButton(page).click();
  await expect(onQuestion.nights(page)).toBeVisible();
  await askNight(page, "wed", "Off").click();
  await nextButton(page).click();
  await skipKids(page);
  await expect(page.getByText("5 dinners", { exact: true })).toBeVisible();

  await page.goBack();
  await expect(onQuestion.kids(page)).toBeVisible();
  await page.goBack();
  await expect(onQuestion.nights(page)).toBeVisible();
  await expect(askNight(page, "wed", "Off")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await page.goBack();
  await expect(onQuestion.likes(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/week$/);

  await page.getByTestId("plan-week").click();
  await toFoods(page);
  await nextButton(page).click();
  for (const d of DAYS.slice(1)) await askNight(page, d, "Off").click();
  await expect(page.getByText("Every night is off. Pick one to cook.")).toBeVisible();
  await expect(nextButton(page)).toBeDisabled();
  await askNight(page, "sat", "Cook").click();
  await expect(nextButton(page)).toBeEnabled();
});

test("Change answers: the answers are as given, back keeps the draft, and new ones make a new draft", async ({ page }) => {
  await newCountOff(page);
  await nineWithSunday(page);
  await openPlan(page);
  await tryAnother(page, "mon").click();
  const swapped = await draftNames(page);
  await page.getByRole("button", { name: "Change answers" }).click();
  await expect(onQuestion.likes(page)).toBeVisible();
  await page.goBack();
  await draftReady(page);
  expect(await draftNames(page)).toEqual(swapped);

  await page.getByRole("button", { name: "Change answers" }).click();
  await toFoods(page);
  await nextButton(page).click();
  await askNight(page, "mon", "Off").click();
  await nextButton(page).click();
  await skipKids(page);
  await planButton(page).click();
  await draftReady(page);
  await expect(night(page, "mon")).toContainText("Left open");
  await expect(underUse(page)).toHaveText("Adds 5 dinners. You can change any of them after.");
});

test("a food that does not save stays typed and is said, and Next waits for it", async ({ page }) => {
  await nineWithSunday(page);
  await page.getByTestId("plan-week").click();
  await toFoods(page);
  await page.route("**/rest/v1/week_use_up*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) })
      : route.fallback(),
  );
  await foodBox(page).fill("eggs, feta");
  await nextButton(page).click();
  await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
  await expect(foodBox(page)).toHaveValue("eggs, feta");
  await expect(onQuestion.foods(page)).toBeVisible();
});

for (const look of ["light", "dark"] as const) {
  test(`the questions at 360 px (${look}): big enough controls, nothing sideways, screenshots`, async ({ page }, testInfo) => {
    test.slow();
    await newCountOff(page);
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    await setLook(page, look);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 360, height: 780 });
    await nineWithSunday(page);
    await page.getByTestId("plan-week").click();
    await toFoods(page);
    await foodBox(page).fill("kidney beans, quinoa, eggs");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(chips(page)).toHaveCount(3);
    const check = async (name: string) => {
      await settled(page);
      expect((await audit(page)).map((p) => `${name} ${p.what}: ${p.detail}`)).toEqual([]);
      await page.screenshot({ path: `${shots}/plan-ask-${name}-${look}.png`, fullPage: true });
    };
    await check("foods");
    await nextButton(page).click();
    await expect(onQuestion.nights(page)).toBeVisible();
    await check("nights");
    await nextButton(page).click();
    await expect(onQuestion.kids(page)).toBeVisible();
    await check("kids");
    await skipKids(page);
    await check("week");
  });
}

for (const [device, width, height] of [["laptop", 1280, 800], ["iPad", 820, 1180]] as const) {
  test(`the questions and the draft on ${device === "iPad" ? "an iPad" : "a laptop"}: nothing sideways, and the photo page where there is room`, async ({ page }) => {
    test.slow();
    await newCountOff(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    const { email } = await nineWithSunday(page);
    const { error } = await (await db(email)).from("meals").update({ photo_url: "https://images.example.test/dinner.jpg" }).neq("name", "");
    expect(error).toBeNull();
    await page.goto("/week");
    const pane = page.locator("[data-split] img");
    const check = async (name: string, split: boolean) => {
      await settled(page);
      await expect(pane).toBeVisible({ visible: split });
      expect((await audit(page)).map((p) => `${name} ${p.what}: ${p.detail}`)).toEqual([]);
    };
    await page.getByTestId("plan-week").click();
    await toFoods(page);
    await foodBox(page).fill("kidney beans, quinoa, eggs");
    await foodBox(page).press("Enter");
    await expect(chips(page)).toHaveCount(3);
    await expect(page.getByRole("list", { name: /of your dinners use these/ }).locator("img").first()).toBeVisible();
    await check("foods", device === "laptop");
    await nextButton(page).click();
    await expect(onQuestion.nights(page)).toBeVisible();
    await check("nights", device === "laptop");
    await nextButton(page).click();
    await expect(onQuestion.kids(page)).toBeVisible();
    await check("kids", device === "laptop");
    await skipKids(page);
    await check("week", device === "laptop");
    await planButton(page).click();
    await draftReady(page);
    await check("draft", false);
  });
}
