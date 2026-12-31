import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { addFromSearch } from "./helpers/flows-a";
import { routeFoodImages } from "./helpers/fixtures";
import { pinToday } from "./helpers/clock";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { soup } from "../lib/fixtures/soup";
import type { Day } from "../lib/domain/weeks";
import { nightOf } from "./helpers/week";

// Basket on iPad and laptop (docs/superpowers/specs/2026-12-15-wide-screens-design.md). Phones are covered by layout.spec.ts.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

/** Taps the dinner on Monday, then Start cooking. */
async function openCook(page: Page, name: string): Promise<void> {
  await nightOf(page, "mon").getByRole("button", { name }).first().click();
  await page.getByRole("dialog", { name }).getByRole("link", { name: "Start cooking" }).click();
}

/** Today where the test households live. */
const today = () => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(new Date()).toLowerCase() as Day;

const mainNav = (page: Page) => page.locator('nav[aria-label="Main"]:visible');

test.describe("shell", () => {
  test("laptop: the menu is words along the top, no bottom bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createHousehold(page, "wide-shell");
    await page.goto("/favorites");
    await expect(mainNav(page)).toHaveCount(1);
    const nav = (await mainNav(page).boundingBox())!;
    expect(nav.y).toBeLessThan(40);
    expect(nav.height).toBeLessThan(100);
    await expect(mainNav(page).getByRole("link", { name: "Recipes" })).toHaveAttribute("aria-current", "page");
    const main = (await page.locator("main").boundingBox())!;
    expect(main.width).toBeLessThanOrEqual(1200);
    expect(main.width).toBeGreaterThan(900);
  });

  test("iPad portrait: the bottom bar, tonight's photo edge to edge, and the words in a centred column", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await createHousehold(page, "wide-portrait");
    await page.goto("/week");
    const nav = (await mainNav(page).boundingBox())!;
    expect(Math.round(nav.y + nav.height)).toBe(1180);
    expect(Math.round((await page.getByTestId("tonight-photo").boundingBox())!.width)).toBe(820);
    const words = (await nightOf(page, "mon").boundingBox())!;
    expect(words.width).toBeGreaterThan(560);
    expect(words.width).toBeLessThanOrEqual(720);
    expect(Math.abs(words.x - (820 - words.width) / 2)).toBeLessThan(2);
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

  test("laptop: tonight's photo and name on the left page, all seven nights as lines beside it, long names wrap, the total under them", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const email = await createHousehold(page, "wide-week");
    const ids = await seedFavorites(email, [{ meal: { ...soup, name: LONG } }]);
    await planMeal(email, ids[LONG], today());
    await page.goto("/week");
    const rows = page.locator('[data-testid^="day-row-"]');
    await expect(rows).toHaveCount(7);
    // The open reveal moves each row 8 px for 240 ms: measure where they rest.
    await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => undefined))));
    const cover = (await page.getByTestId("tonight-photo").boundingBox())!;
    expect(Math.round(cover.x)).toBe(0);
    // The shape of a food photo across the top of the page, not the height of the screen, with its name and buttons under it.
    expect(cover.width / cover.height).toBeGreaterThan(1.28);
    await expect(page.getByTestId("tonight-name")).toHaveText(LONG);
    await expect(page.getByTestId("tonight").getByRole("button", { name: "Open the recipe" })).toBeInViewport();
    const boxes = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y })));
    for (const b of boxes) expect(b.x).toBeGreaterThan(cover.x + cover.width);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y);
    await expect(page.locator('[data-tonight="on"]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    // The day's line, not "How was last night?", which also names Thursday's dinner on a Friday evening.
    await expect(rows.getByText(LONG)).toBeVisible();
    const budget = page.getByTestId("week-budget");
    await expect(budget).toBeVisible();
    await expect(budget.getByRole("link", { name: "See shopping list" })).toBeVisible();
  });

  for (const [w, h] of [[1280, 800], [1920, 1080]]) {
    test(`laptop, ${w} wide: a small photo is never drawn larger than it is, on the week, Favorites and Plan my week`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      const SMALL = 636;
      const body = await sharp({ create: { width: SMALL, height: 393, channels: 3, background: "#a63" } }).jpeg().toBuffer();
      await page.route("https://images.example.test/**", (r) => r.fulfill({ status: 200, contentType: "image/jpeg", body }));
      const email = await createHousehold(page, "wide-small-photo");
      const ids = await seedFavorites(email, [{ meal: soup }]);
      await (await clientFor(email)).from("meals").update({ photo_url: "https://images.example.test/small.jpg", photo_width: SMALL }).eq("id", ids[soup.name]);
      await planMeal(email, ids[soup.name], today());
      for (const path of ["/week", "/favorites", "/week/plan"]) {
        await page.goto(path);
        const next = page.getByRole("button", { name: "Next", exact: true });
        if (path === "/week/plan") await next.click();
        const photo = page.locator('[data-split] img[src*="small.jpg"], img[data-split][src*="small.jpg"]').first();
        await expect(photo).toBeVisible();
        const box = (await photo.boundingBox())!;
        expect(box.width).toBeGreaterThan(400);
        expect(box.width).toBeLessThanOrEqual(SMALL + 1);
        expect(box.height).toBeLessThanOrEqual(400);
      }
    });
  }

  test("a phone keeps tonight first, then the strip, then the budget", async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await createHousehold(page, "wide-week-phone");
    await page.goto("/week");
    const cover = (await page.getByTestId("tonight-photo").boundingBox())!;
    const strip = (await page.getByTestId("day-strip").boundingBox())!;
    const budget = (await page.getByTestId("week-budget").boundingBox())!;
    expect(Math.round(cover.y)).toBe(0);
    expect(strip.y).toBeGreaterThanOrEqual(cover.y + cover.height);
    expect(budget.y).toBeGreaterThan(strip.y);
  });
});

test.describe("list", () => {
  test("iPad portrait: one column of aisles with tall rows; the total stays in view", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const email = await createHousehold(page, "wide-list");
    const ids = await seedFavorites(email, [{ meal: soup }]);
    await planMeal(email, ids[soup.name], "thu");
    await page.goto("/list");
    const groups = page.locator('[role="tabpanel"] [data-testid="list-group"]');
    await expect(groups.first()).toBeVisible();
    expect(await groups.count()).toBeGreaterThan(1);
    const xs = await groups.evaluateAll((els) => els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().x)));
    expect(xs[0]).toBe(xs[1]);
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
  test("laptop: buttons answer a hover, and Tab walks past the skip link and the menu to the week with a visible outline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createHousehold(page, "wide-keys");
    await page.goto("/week");
    const build = page.getByRole("link", { name: "See shopping list" });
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
    expect(order.slice(0, 5)).toEqual(["page:Skip to the page", "nav:Week", "nav:Favorites", "nav:List", "nav:Household"]);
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
