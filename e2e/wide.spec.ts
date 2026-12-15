import { expect, test, type Page } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";

// Basket on iPad and laptop (docs/superpowers/specs/2026-12-15-wide-screens-design.md). Phones are covered by layout.spec.ts.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

const mainNav = (page: Page) => page.locator('nav[aria-label="Main"]:visible');

test.describe("shell", () => {
  test("laptop: a side menu on the left, no bottom bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createHousehold(page, "wide-shell");
    await page.goto("/week");
    await expect(mainNav(page)).toHaveCount(1);
    const nav = (await mainNav(page).boundingBox())!;
    expect(nav.x).toBe(0);
    expect(Math.round(nav.width)).toBe(232);
    expect(nav.height).toBeGreaterThan(800);
    await expect(mainNav(page).getByRole("link", { name: "This week" })).toHaveAttribute("aria-current", "page");
    const main = (await page.locator("main").boundingBox())!;
    expect(main.x).toBeGreaterThanOrEqual(232);
    expect(main.width).toBeLessThanOrEqual(1200);
    expect(main.width).toBeGreaterThan(900);
  });

  test("iPad portrait: the bottom bar, and a wider centred column", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await createHousehold(page, "wide-portrait");
    await page.goto("/week");
    const nav = (await mainNav(page).boundingBox())!;
    expect(Math.round(nav.y + nav.height)).toBe(1180);
    const main = (await page.locator("main").boundingBox())!;
    expect(main.width).toBeGreaterThan(600);
    expect(main.width).toBeLessThanOrEqual(720);
    expect(Math.abs(main.x - (820 - main.width) / 2)).toBeLessThan(2);
  });

  test("a big phone on its side keeps the bottom bar", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 500 });
    await createHousehold(page, "wide-landscape-phone");
    await page.goto("/week");
    const nav = (await mainNav(page).boundingBox())!;
    expect(Math.round(nav.y + nav.height)).toBe(500);
  });
});
