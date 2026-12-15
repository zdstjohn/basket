import { expect, test, type Page } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";

// Swap and tap motion (owner asked Dec 15): the plum pill glides to the tapped tab, presses spring back, and a phone
// set to reduce motion gets short fades instead.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

const pill = (page: Page) => page.locator('[data-testid="nav-pill"]:visible, [data-testid="side-pill"]:visible').first();

test("the tab pill glides to the tapped tab and stays under the new page", async ({ page }) => {
  await createHousehold(page, "motion-pill");
  await page.goto("/week");
  const moved = (await pill(page).getAttribute("style")) ?? "";
  expect(moved).toMatch(/translate[XY]\(0%?|calc\(0 \*/);
  await page.locator('nav[aria-label="Main"]:visible').getByRole("link", { name: "Favorites" }).click();
  // It moves as soon as it is tapped, before the next page arrives, and stays there once it has.
  await expect(pill(page)).toHaveAttribute("style", /translateX\(100%\)|calc\(1 \* 3\.25rem\)/);
  await page.waitForURL("**/favorites");
  await expect(pill(page)).toHaveAttribute("style", /translateX\(100%\)|calc\(1 \* 3\.25rem\)/);
  const glide = await pill(page).evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(glide).toContain("0.56s");
});

test("reduce motion: presses keep their size and the pill only fades quickly", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createHousehold(page, "motion-reduced");
  await page.goto("/week");
  const glide = await pill(page).evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(glide).not.toContain("0.56s");
  const scale = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bk-press-scale").trim());
  expect(scale).toBe("1");
});
