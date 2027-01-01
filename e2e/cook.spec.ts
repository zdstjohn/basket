import { expect, test, type Page } from "@playwright/test";
import { openHousehold } from "./helpers/open-household";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { audit } from "./helpers/audit";
import { setLook } from "./helpers/look";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { waitForWorkerReady } from "./helpers/worker";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { dinnerDate, weekStartFor } from "../lib/domain/weeks";
import { addFromSearch } from "./helpers/flows-a";
import { tacos } from "../lib/fixtures/tacos";
import { soup } from "../lib/fixtures/soup";
import { nightOf } from "./helpers/week";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday; the dinners here are on Monday, so tonight's hero never stands in for the row.
// The two timer tests run a clock they can wind forward, so they install their own instead of pinning the day.
test.beforeEach(async ({ page }, info) => {
  // android-small runs only the 360 px check (it is the small phone that check is for).
  test.skip(info.project.name === "android-small" && !info.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
  if (!info.title.includes("[clock]")) await pinToday(page, "sun");
});

/** A clock that starts at noon on this week's Sunday, Los Angeles time, and can be wound forward. */
async function startClock(page: Page): Promise<void> {
  const sunday = dinnerDate(weekStartFor(new Date(), "sun", "America/Los_Angeles"), "sun");
  await page.clock.install({ time: noonLosAngeles(sunday) });
}

const PAID = ["/api/recipes/search", "/api/meals/draft", "/api/estimates", "/api/kroger/", "spoonacular"];

/** Taps the meal on Monday, then Start cooking. Returns the requests that would cost money, recorded from now on. */
async function openCook(page: Page, name: string): Promise<string[]> {
  const paid: string[] = [];
  page.on("request", (r) => {
    // Only what the cook screen asks for: the week it was opened from may still be pricing its own list as it leaves.
    if (PAID.some((p) => r.url().includes(p)) && !r.frame().url().includes("/week")) paid.push(`${r.url()} from ${r.frame().url()}`);
  });
  await nightOf(page, "mon").getByRole("button", { name }).first().click();
  await page.getByRole("dialog", { name }).getByRole("link", { name: "Start cooking" }).click();
  return paid;
}

test("cook mode: steps, amounts and the swap", async ({ page }) => {
  await createHousehold(page, "cook-steps");
  await addFromSearch(page, { day: "mon", query: "tacos", pick: "Chicken tacos · Allrecipes" });

  const paid = await openCook(page, "Chicken tacos");
  await expect(page).toHaveURL(/\/cook\?meal=[0-9a-f-]+&night=[0-9a-f-]+$/);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);

  await expect(page.getByText("Get ready", { exact: true })).toBeVisible();
  await expect(page.getByText("2 steps")).toBeVisible();
  const chicken = page.getByRole("listitem").filter({ hasText: "boneless chicken thighs" });
  await expect(chicken).toContainText("for 4 of you");
  await expect(page.getByRole("listitem").filter({ hasText: "for Mom" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Start with step 1" }).click();
  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByTestId("cook-step")).toHaveText("Cook the chicken in a skillet over medium heat.");
  await expect(page.getByTestId("swap-note")).toContainText("Mom:");
  await expect(page.getByTestId("swap-note")).toContainText("instead of the chicken");

  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await expect(page.getByTestId("swap-note")).toHaveCount(0);

  // Her place is kept: a reload opens the same step.
  await page.reload();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();

  // Nothing paid was asked for while cooking.
  expect(paid).toEqual([]);
  await page.getByRole("button", { name: "Done cooking" }).click();
  await expect(page).toHaveURL(/\/week$/);
});

test("cook mode: a doubled night says so and goes by the list", async ({ page }) => {
  const email = await createHousehold(page, "cook-double");
  const ids = await seedFavorites(email, [{ meal: tacos, steps: ["Cook the chicken in a skillet over medium heat.", "Warm the tortillas and fill them."] }]);
  await planMeal(email, ids["Chicken tacos"], "mon", 7.6);
  await page.goto("/week");

  await openCook(page, "Chicken tacos");
  await expect(page.getByText("What you need · for your family")).toBeVisible();
  await expect(
    page.getByText("The recipe makes 4 servings. This list is raised to your 7.6, so go by it and not by numbers in the step."),
  ).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "for Mom" }).first()).toBeVisible();
});

test("cook mode [clock]: a timer runs across steps, rings once, and survives a reload and a back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await startClock(page);
  const email = await createHousehold(page, "cook-timer");
  const ids = await seedFavorites(email, [{ meal: { ...soup, name: "Simmered beans" }, steps: ["Simmer the beans for 1 minute.", "Stir in the spinach."] }]);
  await planMeal(email, ids["Simmered beans"], "mon");
  await page.goto("/week");

  const paid = await openCook(page, "Simmered beans");
  await page.getByRole("button", { name: "Start with step 1" }).click();
  await page.getByRole("button", { name: "Start 1 min timer" }).click();
  await expect(page.getByText(/Simmer \d+:\d\d left/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop Simmer timer" })).toBeVisible();

  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  const pill = page.getByRole("button", { name: /^Simmer timer, .* left$/ });
  await expect(pill).toBeVisible();

  const alert = page.getByRole("alert").filter({ hasText: "Simmer is done" });
  await page.clock.fastForward("01:01");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("From step 1 · 1 minute");
  await alert.getByRole("button", { name: "1 more minute" }).click();
  await expect(alert).toHaveCount(0);
  await expect(pill).toBeVisible();

  await page.reload();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Simmer timer, (0:\d\d|1:00) left$/ })).toBeVisible();

  await page.clock.fastForward("01:01");
  await expect(alert).toBeVisible();
  // Opened on a timer that has already finished: it shows at once, with nothing thrown. (WebKit also reports requests
  // cut short by a page change as page errors, so only this reload is watched.)
  errors.length = 0;
  await page.reload();
  await expect(alert).toBeVisible();
  expect(errors).toEqual([]);
  await alert.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Simmer timer/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Back one step" }).click();
  await page.getByRole("button", { name: "Start 1 min timer" }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/week$/);
  await openCook(page, "Simmered beans");
  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop Simmer timer" })).toBeVisible();

  await page.getByRole("button", { name: "Stop cooking" }).click();
  await expect(page.getByRole("dialog", { name: "A timer is still running" })).toBeVisible();
  await page.getByRole("button", { name: "Leave and stop the timer" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await openCook(page, "Simmered beans");
  await expect(page.getByText(/Step \d of 2|Get ready/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Simmer timer/ })).toHaveCount(0);

  expect(paid).toEqual([]);
});

const GET_READY_LINE = "The screen stays on while you cook.";
const MAY_DIM_LINE = "This phone may dim the screen while you cook. Tap it now and then to keep it awake.";

test("cook mode [clock]: the screen is held on, and says so when it cannot be", async ({ page }) => {
  await startClock(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __locks: number };
    w.__locks = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: () => {
          w.__locks += 1;
          return Promise.resolve({ release() {}, addEventListener() {} });
        },
      },
    });
  });
  const email = await createHousehold(page, "cook-awake");
  const ids = await seedFavorites(email, [{ meal: { ...soup, name: "Simmered beans" }, steps: ["Simmer the beans for 1 minute."] }]);
  await planMeal(email, ids["Simmered beans"], "mon");
  await page.goto("/week");
  await openCook(page, "Simmered beans");
  await expect(page.getByText(GET_READY_LINE)).toBeVisible();
  const locks = () => page.evaluate(() => (window as unknown as { __locks: number }).__locks);
  await expect.poll(locks).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(locks).toBe(2);

  // A phone whose lock is refused is told the screen may dim.
  const other = await page.context().newPage();
  await routeFoodImages(other);
  await other.addInitScript(() => {
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: () => Promise.reject(new DOMException("no", "NotAllowedError")) },
    });
  });
  await other.goto(page.url());
  await expect(other.getByText(MAY_DIM_LINE)).toBeVisible();
  await other.close();
});

test("cook mode: no steps, with a link, then add and change them", async ({ page }) => {
  const email = await createHousehold(page, "cook-nosteps");
  const ids = await seedFavorites(email, [
    { meal: { ...soup, name: "Broccolini quinoa pilaf" }, steps: null, sourceUrl: "https://www.budgetbytes.com/fake-pilaf" },
  ]);
  await planMeal(email, ids["Broccolini quinoa pilaf"], "mon");
  await page.goto("/week");

  const paid = await openCook(page, "Broccolini quinoa pilaf");
  await expect(page.getByRole("heading", { name: "We don’t have the steps for this one" })).toBeVisible();
  const link = page.getByRole("link", { name: "Open the recipe on Budget Bytes" });
  await expect(link).toHaveAttribute("href", "https://www.budgetbytes.com/fake-pilaf");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByText("Timers only ring while Basket is on screen. Come back here before one ends.")).toBeVisible();

  await page.getByRole("button", { name: "Set a timer" }).click();
  await page.getByRole("button", { name: "15 min", exact: true }).click();
  await page.getByRole("button", { name: "Start 15 min timer" }).click();
  await expect(page.getByRole("group", { name: "15 min timer, 15:00 left" })).toBeVisible();

  await page.getByRole("button", { name: "Add the steps yourself" }).click();
  const dialog = page.getByRole("dialog", { name: "Add the steps" });
  const box = dialog.getByLabel("Steps");
  await box.fill("a".repeat(1100));
  await expect(dialog.getByText("Step 1 is longer than 1,000 characters. Put a line break where the next step starts.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save steps" })).toBeDisabled();
  await box.fill("1. Simmer the quinoa for 1 minute.\n2. Fluff and serve.");
  await expect(dialog.getByText("2 steps · 1 timer found")).toBeVisible();
  await dialog.getByRole("button", { name: "Save steps" }).click();
  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start 1 min timer" })).toBeVisible();

  const sb = await clientFor(email);
  const read = async () => (await sb.from("meals").select("steps").eq("id", ids["Broccolini quinoa pilaf"]).single()).data?.steps;
  expect(await read()).toEqual(["Simmer the quinoa for 1 minute.", "Fluff and serve."]);

  // An edit closed with ✕ is thrown away: the next open shows the saved steps.
  await page.getByRole("button", { name: "Ingredients" }).click();
  await page.getByRole("button", { name: "Change the steps" }).click();
  const change = page.getByRole("dialog", { name: "Change the steps" });
  await change.getByLabel("Steps").fill("pasted by mistake");
  await change.getByRole("button", { name: "Close" }).click();
  await expect(change).toHaveCount(0);
  await page.getByRole("button", { name: "Ingredients" }).click();
  await page.getByRole("button", { name: "Change the steps" }).click();
  await expect(change.getByLabel("Steps")).toHaveValue("Simmer the quinoa for 1 minute.\nFluff and serve.");
  await change.getByLabel("Steps").fill("Rinse the quinoa.\nFluff and serve.");
  await change.getByRole("button", { name: "Save steps" }).click();
  await expect(page.getByTestId("cook-step")).toHaveText("Rinse the quinoa.");
  expect(await read()).toEqual(["Rinse the quinoa.", "Fluff and serve."]);
  expect(paid).toEqual([]);
});

test("cook mode: a meal typed by hand has no link to follow", async ({ page }) => {
  const email = await createHousehold(page, "cook-handmade");
  const ids = await seedFavorites(email, [{ meal: { ...soup, name: "Leftover fried rice" }, steps: null }]);
  await planMeal(email, ids["Leftover fried rice"], "mon");
  await page.goto("/week");

  await openCook(page, "Leftover fried rice");
  await expect(page.getByRole("heading", { name: "This one has no steps yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Open the recipe/ })).toHaveCount(0);
  await expect(page.getByText("Timers only ring while Basket is on screen")).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------------------------
// Allergy, no signal mid-cook, sign-out, and both looks

const SAFE_WORDS = /safe|nut-free|free of|no allergens/i;
const withAllergy = (name: string, age: number, allergies: string[]): PersonInput[] =>
  FAMILY.map((p) => (p.name === name && p.age === age ? { ...p, allergies } : p));

test("cook mode: the allergy flag shows at the table, on Get ready and in Ingredients, and a resumed cook keeps it", async ({ page }) => {
  const email = await createHousehold(page, "cook-allergy", withAllergy("Daughter", 4, ["chicken"]));
  const ids = await seedFavorites(email, [{ meal: tacos, steps: ["Cook the chicken in a skillet over medium heat.", "Warm the tortillas and fill them."] }]);
  await planMeal(email, ids["Chicken tacos"], "mon");
  await page.goto("/week");

  const paid = await openCook(page, "Chicken tacos");
  await expect(page.getByText("Get ready", { exact: true })).toBeVisible();
  const box = page.getByTestId("allergy-box");
  await expect(box).toBeVisible();
  await expect(box).toContainText("Daughter");
  await expect(box).toContainText("chicken");
  await expect(page.getByText(SAFE_WORDS)).toHaveCount(0);

  await page.getByRole("button", { name: "Start with step 1" }).click();
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();

  await page.getByRole("button", { name: "Ingredients" }).click();
  const sheet = page.getByRole("dialog", { name: "Ingredients" });
  await expect(sheet.getByTestId("allergy-box")).toBeVisible();
  await expect(sheet.getByTestId("allergy-box")).toContainText("Daughter");
  await expect(page.getByText(SAFE_WORDS)).toHaveCount(0);
  expect(paid).toEqual([]);
});

test.describe("no signal", () => {
  // The kept page and the worker are real here, as in pwa.spec.ts, so this runs in Chromium only.
  test.use({ serviceWorkers: "allow" });
  test.skip(({ browserName }) => browserName !== "chromium", "service worker check runs in Chromium");

  test("cook mode: no signal mid-cook keeps cooking, then sign-out clears the phone", async ({ page, context }) => {
    const email = await createHousehold(page, "cook-offline");
    await waitForWorkerReady(page);
    const ids = await seedFavorites(email, [{ meal: { ...soup, name: "Simmered beans" }, steps: ["Simmer the beans for 1 minute.", "Stir in the spinach."] }]);
    await planMeal(email, ids["Simmered beans"], "mon");
    await page.goto("/week");

    const paid = await openCook(page, "Simmered beans");
    await page.getByRole("button", { name: "Start with step 1" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Step 2 of 2")).toBeVisible();
    // Kept only when both the /cook page and this recipe are on the phone.
    await expect(page.locator('[data-testid="cook"][data-offline-ready="on"]')).toBeAttached({ timeout: 15_000 });

    await page.getByRole("button", { name: "Ingredients" }).click();
    await page.getByRole("button", { name: "Set a timer" }).click();
    await page.getByLabel("Or type the minutes").fill("1");
    await page.getByRole("button", { name: "Start 1 min timer" }).click();
    const pill = page.getByRole("group", { name: /^1 min timer, .* left$/ });
    await expect(pill).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText("Step 2 of 2")).toBeVisible();
    await expect(pill).toBeVisible();
    await expect(page.getByText("Get ready", { exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Back one step" }).click();
    await expect(page.getByText("Step 1 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Stop cooking" }).click();
    const leave = page.getByRole("dialog", { name: "A timer is still running" });
    await expect(leave).toBeVisible();
    await leave.getByRole("button", { name: "Keep cooking" }).click();
    await expect(leave).toHaveCount(0);
    await expect(page.getByText("Step 1 of 2")).toBeVisible();

    // A recipe never opened on this phone cannot be had without signal, and says so at once (no network retries).
    await page.goto("/cook?meal=00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "You’re offline, and this recipe isn’t on this phone yet" })).toBeVisible({ timeout: 5_000 });

    await context.setOffline(false);
    await openHousehold(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    const after = await page.evaluate(async () => ({
      keys: Object.keys(localStorage).filter((k) => /^cook[:-]/.test(k)),
      cached: (await (await caches.open("basket-offline-v1")).keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith("/cook")),
    }));
    expect(after.keys).toEqual([]);
    expect(after.cached).toEqual([]);
    expect(paid).toEqual([]);
  });
});

// The long things a real kitchen has: a 70-character name, a 900-character step, six timers.
const LONG_A = "Slow simmered white bean and spinach soup with lemon and garlic breads";
const LONG_B = "Weeknight crispy rice bowls with pickled carrots and sesame chili oils";
const BUSY_STEPS = [
  "Simmer the beans for 5 minutes, then rest them for 10 minutes.",
  `${"Simmer the beans for 15 minutes, then rest them for 20 minutes, then warm the pot for 30 minutes. Keep stirring gently so nothing catches on the bottom. "
    .repeat(8)
    .slice(0, 899)}.`,
  "Stir in the spinach.",
];

/** Lets the sheet's slide and the banner's fade finish, so the audit and the picture see the screen at rest. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => (a instanceof CSSAnimation || a instanceof CSSTransition) && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

for (const look of ["light", "dark"] as const) {
  test(`cook mode [clock] at 360 px (${look}): big controls, nothing sideways, six timers, screenshots`, async ({ page }, testInfo) => {
    test.slow();
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await setLook(page, look);
    await page.setViewportSize({ width: 360, height: 780 });
    await startClock(page);
    expect(LONG_A).toHaveLength(70);
    expect(LONG_B).toHaveLength(70);
    expect(BUSY_STEPS[1]).toHaveLength(900);

    const email = await createHousehold(page, `cook-360-${look}`);
    const ids = await seedFavorites(email, [
      { meal: { ...soup, name: LONG_A }, steps: BUSY_STEPS },
      { meal: { ...soup, name: LONG_B }, steps: null },
    ]);
    await planMeal(email, ids[LONG_A], "mon");
    await planMeal(email, ids[LONG_B], "tue");
    await page.goto("/week");

    /** The screen as it is: nothing for the layout rules to find, and a picture of it. */
    // A sheet scrolls its own content (data-testid="sheet-scroll"), which the audit's "content under the bottom edge" rule reads
    // as overflow. For a sheet that one rule is swapped for: the sheet sits inside the screen and its list scrolls.
    const check = async (screen: string, o: { sheet?: boolean } = {}) => {
      await settled(page);
      const found = await audit(page);
      if (o.sheet) {
        expect(found.filter((p) => p.what !== "content under the nav or bottom edge"), screen).toEqual([]);
        const dialog = await page.getByRole("dialog").boundingBox();
        expect(dialog!.y).toBeGreaterThanOrEqual(0);
        expect(dialog!.y + dialog!.height).toBeLessThanOrEqual(780);
        expect(await page.getByTestId("sheet-scroll").evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
      } else expect(found, screen).toEqual([]);
      await page.screenshot({ path: `${shots}/cook-${screen}-${look}.png` });
    };
    const tall = async (name: string | RegExp) => {
      const box = await page.getByRole("button", { name }).boundingBox();
      expect(box, `${name}`).not.toBeNull();
      expect(Math.round(box!.height * 100) / 100).toBeGreaterThanOrEqual(52);
    };

    const paid = await openCook(page, LONG_A);
    await expect(page.getByText("Get ready", { exact: true })).toBeVisible();
    // WebKit reports the week's reads, cut short when it was left, as page errors; only what the cook screen does is watched.
    errors.length = 0;
    await page.getByRole("button", { name: "Start with step 1" }).click();
    await page.getByRole("button", { name: "Start 5 min timer" }).click();
    await page.getByRole("button", { name: "Start 10 min timer" }).click();
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    for (const n of [15, 20, 30]) await page.getByRole("button", { name: `Start ${n} min timer` }).click();
    await page.getByRole("button", { name: "Ingredients" }).click();
    await page.getByRole("button", { name: "Set a timer" }).click();
    await page.getByLabel("Or type the minutes").fill("1");
    await page.getByRole("button", { name: "Start 1 min timer" }).click();
    // Six run: this step's three count down in the step, the other three ride along at the top.
    await expect(page.locator('[aria-label$=" left"]')).toHaveCount(3);
    await expect(page.getByRole("button", { name: /^Stop .* timer$/ })).toHaveCount(3);

    // The long step, with Back and Next both on the bar.
    await expect(page.getByTestId("cook-step")).toHaveText(BUSY_STEPS[1]);
    await tall("Back one step");
    await tall("Next step");
    await check("long-step");

    await page.getByRole("button", { name: "Ingredients" }).click();
    await expect(page.getByRole("dialog", { name: "Ingredients" })).toBeVisible();
    await check("ingredients", { sheet: true });
    await page.getByRole("button", { name: "Set a timer" }).click();
    await expect(page.getByRole("dialog", { name: "Set a timer" })).toBeVisible();
    await check("set-timer", { sheet: true });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Stop cooking" }).click();
    await expect(page.getByRole("dialog", { name: "A timer is still running" })).toBeVisible();
    await check("leave", { sheet: true });
    await page.getByRole("button", { name: "Keep cooking" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Get ready again: the saved place goes, the timers stay.
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cook-place:")).forEach((k) => localStorage.removeItem(k)));
    await page.reload();
    await expect(page.getByText("Get ready", { exact: true })).toBeVisible();
    await expect(page.locator('[aria-label$=" left"]')).toHaveCount(6);
    await check("get-ready");

    // The 1 minute timer rings: the banner says so in words.
    await page.getByRole("button", { name: "Start with step 1" }).click();
    await page.clock.fastForward("01:01");
    await expect(page.getByRole("alert").filter({ hasText: "1 min is done" })).toBeVisible();
    await tall("Next step");
    await check("done");

    // The other dinner has no steps; the first one's timers still ride along.
    await page.goto(`/cook?meal=${ids[LONG_B]}`);
    await expect(page.getByRole("heading", { name: "This one has no steps yet" })).toBeVisible();
    await check("no-steps");
    await page.getByRole("button", { name: "Add the steps yourself" }).click();
    await expect(page.getByRole("dialog", { name: "Add the steps" })).toBeVisible();
    await check("add-steps", { sheet: true });

    expect(paid).toEqual([]);
    expect(errors).toEqual([]);
  });
}
