import { expect, test, type Page } from "@playwright/test";
import { addFromSearch } from "./helpers/flows-a";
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

test.describe("dialog", () => {
  test("iPad portrait: a dinner opens as a centred dialog; Esc and a click outside close it", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await createHousehold(page, "wide-dialog");
    await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
    await page.goto("/week");
    const tile = page.locator('[data-testid="day-row-thu"] button').first();
    await tile.click();
    const panel = page.getByTestId("sheet-panel");
    await expect(panel).toBeVisible();
    await page.waitForTimeout(500);
    const box = (await panel.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(600);
    expect(Math.abs(box.x - (820 - box.width) / 2)).toBeLessThan(2);
    expect(box.y).toBeGreaterThan(10);
    expect(Math.round(box.y + box.height)).toBeLessThan(1180);
    await expect(page.getByTestId("sheet-drag")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(tile).toBeFocused();
    await tile.click();
    await expect(panel).toBeVisible();
    await page.mouse.click(20, 20);
    await expect(panel).toBeHidden();
  });

  test("a phone still gets the bottom sheet", async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await createHousehold(page, "wide-dialog-phone");
    await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
    await page.goto("/week");
    await page.locator('[data-testid="day-row-thu"] button').first().click();
    const panel = page.getByTestId("sheet-panel");
    await expect(panel).toBeVisible();
    await page.waitForTimeout(600);
    const box = (await panel.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(874);
    await expect(page.getByTestId("sheet-drag")).toBeVisible();
  });
});
