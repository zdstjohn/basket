import { expect, test, type Page } from "@playwright/test";
import { createHousehold } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { planMeal, seedFavorites } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { addFromSearch } from "./helpers/flows-a";
import { tacos } from "../lib/fixtures/tacos";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other specs.
test.use({ serviceWorkers: "block" });

// Tonight is Sunday; the dinners here are on Monday, so tonight's hero never stands in for the row.
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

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
