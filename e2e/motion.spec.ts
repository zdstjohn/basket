import { expect, test, type Page } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";

// Swap and tap motion (owner asked Dec 15): the mark under the tabs moves the moment one is tapped, presses spring back, and a phone
// set to reduce motion gets short fades instead.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

const nav = (page: Page) => page.locator('nav[aria-label="Main"]:visible');

test("the mark moves to the tapped tab at once, before the next page arrives, and stays there", async ({ page }) => {
  await createHousehold(page, "motion-tab");
  await page.goto("/week");
  const week = nav(page).getByRole("link", { name: "Week", exact: true });
  const favorites = nav(page).getByRole("link", { name: "Favorites" });
  await expect(week).toHaveClass(/font-bold/);
  // Hold the next page back, so only the tap can have moved the mark.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/favorites/, async (route) => {
    await held;
    await route.continue();
  });
  await favorites.click();
  await expect(favorites).toHaveClass(/font-bold/);
  await expect(week).not.toHaveClass(/font-bold/);
  release();
  await page.waitForURL("**/favorites");
  await expect(favorites).toHaveAttribute("aria-current", "page");
  await expect(favorites).toHaveClass(/font-bold/);
});

test("reduce motion: presses keep their size", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createHousehold(page, "motion-reduced");
  await page.goto("/week");
  const scale = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bk-press-scale").trim());
  expect(scale).toBe("1");
});
