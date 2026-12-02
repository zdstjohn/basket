import { expect, test, type Page } from "@playwright/test";
import { createHousehold } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { planMeal, seedFavorites } from "./helpers/db";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { dinnerDate, weekStartFor } from "../lib/domain/weeks";
import { addFromSearch } from "./helpers/flows-a";
import { tacos } from "../lib/fixtures/tacos";
import { soup } from "../lib/fixtures/soup";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday; the dinners here are on Monday, so tonight's hero never stands in for the row.
// The two timer tests run a clock they can wind forward, so they install their own instead of pinning the day.
test.beforeEach(async ({ page }, info) => {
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
  await page.getByTestId("day-row-mon").getByRole("button", { name }).first().click();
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
  await expect(page.getByRole("button", { name: /^Simmer timer, .* left$/ })).toBeVisible();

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
