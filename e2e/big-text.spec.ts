import { expect, test, type Page } from "@playwright/test";
import { pinToday } from "./helpers/clock";
import { createHousehold } from "./helpers/household";
import { chooseStore } from "./helpers/fred-meyer";
import { addFromSearch } from "./helpers/flows-a";
import { routeFoodImages } from "./helpers/fixtures";
import type { Day } from "../lib/domain/weeks";

// Text at twice its size, a phone held sideways, the keyboard alone, and the first screen before any script has run.

async function family(page: Page, day: Day | null = null) {
  await routeFoodImages(page);
  if (!day) await pinToday(page, "sun"); // Thursday is still ahead
  await createHousehold(page);
  await chooseStore(page);
  await addFromSearch(page, { day: day ?? "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
}

const settled = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".bk-turn")).toHaveCount(0);
};

/** Words that run off the side of the screen. */
const offSide = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("dialog[open]") ?? document.body;
    return [...root.querySelectorAll<HTMLElement>("*")]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && !el.closest("[data-scroll-x], .bk-scroll-x, [aria-hidden=true], .sr-only"))
      .filter((el) => el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .map((el) => el.textContent!.trim().slice(0, 40));
  });

test("text at twice its size: nothing runs off the side, and the choices stay apart", async ({ page }) => {
  await family(page);
  await page.setViewportSize({ width: 412, height: 839 });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "32px"; }));

  for (const path of ["/week", "/list", "/favorites", "/household"]) {
    await page.goto(path);
    await settled(page);
    expect(await offSide(page), path).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(412);
  }

  // Cook, Quick and Off: each word inside its own button.
  await page.goto("/week/plan");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const nights = page.getByRole("radiogroup").first();
  await expect(nights).toBeVisible();
  const spill = await nights.getByRole("radio").evaluateAll((all) =>
    all.filter((b) => {
      const words = document.createRange();
      words.selectNodeContents(b);
      return words.getBoundingClientRect().width > b.getBoundingClientRect().width + 1;
    }).length,
  );
  expect(spill).toBe(0);

  // The bar at the bottom scrolls with the page rather than covering half of it.
  const next = (await page.locator(".bk-bar").boundingBox())!;
  const last = (await page.getByRole("radiogroup").last().boundingBox())!;
  expect(next.y).toBeGreaterThanOrEqual(last.y + last.height);
});

test("a phone held sideways keeps the list in view", async ({ page }) => {
  await family(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/list");
  await settled(page);
  const row = page.getByTestId("list-row").first();
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  // Nothing but the four tabs is pinned over the page.
  const bar = (await page.locator(".bk-bar").boundingBox())!;
  const rows = await page.getByTestId("list-row").last().boundingBox();
  expect(bar.y).toBeGreaterThan(rows!.y);
});

test("on a laptop the words on the cover stay inside it", async ({ page }) => {
  await family(page);
  for (const [width, height] of [[1280, 800], [1440, 900], [1024, 640], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/week");
    await settled(page);
    const words = (await page.getByTestId("tonight-name").boundingBox())!;
    const cover = (await page.getByTestId("tonight-photo").boundingBox())!;
    expect(words.y, `${width}`).toBeGreaterThanOrEqual(cover.y);
    expect(words.y + words.height, `${width}`).toBeLessThanOrEqual(cover.y + cover.height);
  }
});

test("by keyboard: straight to the page, and never under the pinned bar", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari tabs to links only when that is turned on");
  await family(page);
  await page.goto("/list");
  await settled(page);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();

  const hidden: string[] = [];
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press("Tab");
    const under = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const bar = document.querySelector(".bk-bar");
      if (!bar || el === document.body || !el.closest('[role="tabpanel"]')) return null;
      return el.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1 ? (el.getAttribute("aria-label") ?? el.textContent) : null;
    });
    if (under) hidden.push(under);
  }
  expect(hidden).toEqual([]);
});

test("the week and the favorites are on the page before any script runs", async ({ page, browser, baseURL }) => {
  // On the real day: the server draws the nights by its own clock, so a pinned one would never match it.
  const today = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(new Date()).toLowerCase() as Day;
  await family(page, today);
  const agent = await page.evaluate(() => navigator.userAgent);
  test.skip(!/iPhone|Android.*Mobile/.test(agent), "only a phone gets its week drawn on the server");
  const context = await browser.newContext({ storageState: await page.context().storageState(), javaScriptEnabled: false, userAgent: agent, viewport: { width: 412, height: 839 }, baseURL });
  const still = await context.newPage();
  await still.goto("/week");
  await expect(still.getByTestId("tonight-name")).toHaveText("Chicken tacos");
  await still.goto("/favorites");
  // It leads the page until a browser has measured its small photo, and is a row from then on.
  await expect(still.locator("[data-testid='favorite-lead'], [data-testid='recipe-row']")).toContainText("Chicken tacos");
  await context.close();

  // And the script takes that page over as it is, without drawing it again.
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && /hydrat|did not match|#4\d\d/i.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/week");
  await settled(page);
  await page.goto("/favorites");
  await settled(page);
  expect(errors).toEqual([]);
});
