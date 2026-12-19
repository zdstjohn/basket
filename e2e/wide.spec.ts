import { expect, test, type Page } from "@playwright/test";
import { addFromSearch } from "./helpers/flows-a";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { planMeal, seedFavorites } from "./helpers/db";
import { soup } from "../lib/fixtures/soup";

// Basket on iPad and laptop (docs/superpowers/specs/2026-12-15-wide-screens-design.md). Phones are covered by layout.spec.ts.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

/** Taps the dinner on Monday, then Start cooking. */
async function openCook(page: Page, name: string): Promise<void> {
  await page.getByTestId("day-row-mon").getByRole("button", { name }).first().click();
  await page.getByRole("dialog", { name }).getByRole("link", { name: "Start cooking" }).click();
}

const mainNav = (page: Page) => page.locator('nav[aria-label="Main"]:visible');

test.describe("shell", () => {
  test("laptop: a side menu on the left, no bottom bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createHousehold(page, "wide-shell");
    await page.goto("/week");
    await expect(mainNav(page)).toHaveCount(1);
    const nav = (await mainNav(page).boundingBox())!;
    // A floating rounded card (Pantry shelf), 16px in from the left edge.
    expect(nav.x).toBe(16);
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

test.describe("this week", () => {
  const LONG = "Slow simmered white bean and spinach soup with lemon and garlic breads";

  test("laptop: all seven nights in one row, tonight marked, long names wrap, the three cards below", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const email = await createHousehold(page, "wide-week");
    const ids = await seedFavorites(email, [{ meal: { ...soup, name: LONG } }]);
    await planMeal(email, ids[LONG], "thu");
    await page.goto("/week");
    const tiles = page.locator('[data-testid^="day-row-"]');
    await expect(tiles).toHaveCount(7);
    // The open reveal moves each tile 8 px for 240 ms: measure where they rest.
    await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => undefined))));
    const boxes = await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y })));
    // One row; tonight is lifted 10px above the others (Pantry shelf).
    const tonightAt = await tiles.evaluateAll((els) => els.findIndex((e) => e.getAttribute("data-tonight") === "on"));
    const rest = boxes.filter((_, i) => i !== tonightAt);
    expect(new Set(rest.map((b) => Math.round(b.y))).size).toBe(1);
    if (tonightAt >= 0) expect(Math.round(rest[0].y - boxes[tonightAt].y)).toBe(10);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x);
    await expect(page.locator('[data-tonight="on"]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    // The day tile, not "How was last night?", which also names Thursday's dinner on a Friday evening.
    await expect(tiles.getByText(LONG)).toBeVisible();
    const cards = page.getByTestId("week-wide-cards");
    await expect(cards).toBeVisible();
    await expect(cards.getByRole("link", { name: "Build shopping list" })).toBeVisible();
  });

  test("a phone keeps tonight first and the budget bar at the bottom", async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await createHousehold(page, "wide-week-phone");
    await page.goto("/week");
    await expect(page.getByTestId("week-wide-cards")).toHaveCount(0);
    await expect(page.locator('[data-tonight="on"]')).toHaveCount(0);
  });
});

test.describe("list", () => {
  test("iPad portrait: aisles in two columns with tall rows; the total stays in view", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const email = await createHousehold(page, "wide-list");
    const ids = await seedFavorites(email, [{ meal: soup }]);
    await planMeal(email, ids[soup.name], "thu");
    await page.goto("/list");
    const groups = page.locator('[role="tabpanel"] [data-testid="list-group"]');
    await expect(groups.first()).toBeVisible();
    expect(await groups.count()).toBeGreaterThan(1);
    const ys = await groups.evaluateAll((els) => els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().y)));
    expect(ys[0]).toBe(ys[1]);
    const rowH = await page.locator('[role="tabpanel"] li').first().evaluate((e) => e.getBoundingClientRect().height);
    expect(rowH).toBeGreaterThanOrEqual(56);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // The total is read out from a hidden live span; its visible bar is the span's parent.
    await expect(page.getByTestId("list-total").locator("..")).toBeInViewport();
  });

  test("a phone keeps one column", async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    const email = await createHousehold(page, "wide-list-phone");
    const ids = await seedFavorites(email, [{ meal: soup }]);
    await planMeal(email, ids[soup.name], "thu");
    await page.goto("/list");
    const groups = page.locator('[role="tabpanel"] [data-testid="list-group"]');
    await expect(groups.first()).toBeVisible();
    const xs = await groups.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
    expect(new Set(xs).size).toBe(1);
  });
});

test.describe("cook mode", () => {
  test("iPad landscape: ingredients beside a big step, and big Back and Next", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await createHousehold(page, "wide-cook");
    await addFromSearch(page, { day: "mon", query: "tacos", pick: "Chicken tacos · Allrecipes" });
    await openCook(page, "Chicken tacos");
    await page.getByRole("button", { name: "Start with step 1" }).click();
    await page.getByRole("button", { name: "Next step" }).waitFor();
    const side = page.getByTestId("cook-side-ingredients");
    await expect(side).toBeVisible();
    await expect(side.getByRole("listitem").filter({ hasText: "boneless chicken thighs" })).toBeVisible();
    const sideBox = (await side.boundingBox())!;
    const stepBox = (await page.getByTestId("cook-step").boundingBox())!;
    expect(sideBox.x + sideBox.width).toBeLessThanOrEqual(stepBox.x);
    expect(sideBox.width).toBeGreaterThan(300);
    expect(await page.getByTestId("cook-step").evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(30);
    expect((await page.getByRole("button", { name: "Next step" }).boundingBox())!.height).toBeGreaterThanOrEqual(72);
    await expect(page.getByTestId("swap-note")).toBeVisible();
  });

  test("a phone keeps ingredients in their sheet", async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await createHousehold(page, "wide-cook-phone");
    await addFromSearch(page, { day: "mon", query: "tacos", pick: "Chicken tacos · Allrecipes" });
    await openCook(page, "Chicken tacos");
    await page.getByRole("button", { name: "Start with step 1" }).click();
    await expect(page.getByTestId("cook-side-ingredients")).toBeHidden();
  });
});

test.describe("mouse and keyboard", () => {
  // A laptop with a mouse: the phone projects emulate touch screens, which (rightly) have no hover.
  test.use({ isMobile: false, hasTouch: false });
  test("laptop: buttons answer a hover, and Tab walks the side menu then the week with a visible outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createHousehold(page, "wide-keys");
    await page.goto("/week");
    const build = page.getByRole("link", { name: "Build shopping list" });
    await build.waitFor();
    const shade = () => build.evaluate((e) => getComputedStyle(e).backgroundImage);
    const before = await shade();
    await build.hover();
    await expect.poll(shade).not.toBe(before);

    await page.mouse.move(0, 0);
    await page.locator("body").focus();
    await page.keyboard.press("Tab");
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return null;
        const s = getComputedStyle(el);
        return { text: (el.textContent ?? "").trim().slice(0, 20), inNav: !!el.closest("nav"), outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 };
      });
      if (info) {
        order.push(`${info.inNav ? "nav" : "page"}:${info.text}`);
        expect(info.outline, info.text).toBe(true);
      }
      await page.keyboard.press("Tab");
    }
    expect(order.slice(0, 4)).toEqual(["nav:This week", "nav:Favorites", "nav:List", "nav:Household"]);
  });
});

test.describe("review fixes", () => {
  const withAllergy = (name: string, age: number, allergies: string[]): PersonInput[] =>
    FAMILY.map((p) => (p.name === name && p.age === age ? { ...p, allergies } : p));

  test("iPad landscape cook mode keeps the allergy box beside the step", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await createHousehold(page, "wide-cook-allergy", withAllergy("Daughter", 4, ["chicken"]));
    await addFromSearch(page, { day: "mon", query: "tacos", pick: "Chicken tacos · Allrecipes" });
    await openCook(page, "Chicken tacos");
    await page.getByRole("button", { name: "Start with step 1" }).click();
    const box = page.getByTestId("cook-side-ingredients").getByTestId("allergy-box");
    await expect(box).toBeVisible();
    await expect(box).toContainText("Daughter");
    await expect(box).toContainText("chicken");
  });

  for (const size of [
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
  ]) {
    test(`empty nights stay inside their column at ${size.width} px`, async ({ page }) => {
      await page.setViewportSize(size);
      await createHousehold(page, `wide-open-${size.width}`);
      await page.goto("/week");
      const tiles = page.locator('[data-testid^="day-row-"]');
      await expect(tiles).toHaveCount(7);
      await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => undefined))));
      const spill = await tiles.evaluateAll((els) =>
        els.flatMap((tile) => {
          const t = tile.getBoundingClientRect();
          return [...tile.querySelectorAll("*")]
            .map((c) => c.getBoundingClientRect())
            .filter((r) => r.width > 0 && (r.left < t.left - 1 || r.right > t.right + 1))
            .map(() => tile.getAttribute("data-testid"));
        }),
      );
      expect(spill).toEqual([]);
    });
  }
});
