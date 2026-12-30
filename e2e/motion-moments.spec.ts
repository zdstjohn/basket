import { expect, test, type Page } from "@playwright/test";
import { pinToday } from "./helpers/clock";
import { clientFor, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { getMyHousehold } from "../lib/db/queries/household";
import { getOrCreateWeek, setWeekMeal } from "../lib/db/queries/weeks";
import { weekStartFor, type Day } from "../lib/domain/weeks";
import { addDays } from "../lib/week/format";
import { chili, falafel, jambalaya, pilaf, soup } from "../lib/fixtures/plan";

/*
 * The seven moments that move food and words (docs/design/design-values.md, Motion). Each test reads what the moment did
 * from a log, never from a timer, and checks that it left nothing behind and never held up a tap.
 */

// The service worker would let image requests skip page.route on WebKit.
test.use({ serviceWorkers: "block" });

const PROPS = ["bk-word", "bk-rising", "bk-line", "bk-slip", "bk-loose", "bk-leaf", "bk-leaving", "bk-under", "bk-over"];
const STEPS = ["Heat the oil and add the onion.", "Simmer for 8 minutes, stirring now and then.", "Stir in the beans and the greens.", "Ladle into bowls."];

declare global {
  interface Window {
    __props: Record<string, number>;
    __moved: string[];
  }
}

/** Counts every prop a moment brings on, and lists every property that is animated from script. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript((props) => {
    window.__props = {};
    window.__moved = [];
    const counted = new WeakSet<Element>();
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
      for (const f of Array.isArray(frames) ? frames : []) window.__moved.push(...Object.keys(f));
      return animate.call(this, frames, options);
    } as typeof Element.prototype.animate;
    new MutationObserver((records) => {
      for (const r of records)
        r.addedNodes.forEach((n) => {
          if (!(n instanceof Element)) return;
          // A prop can arrive on its own and again inside the page that holds it: each is counted once.
          for (const el of [n, ...n.querySelectorAll("*")]) {
            if (counted.has(el)) continue;
            counted.add(el);
            for (const c of props) if (el.classList.contains(c)) window.__props[c] = (window.__props[c] ?? 0) + 1;
          }
        });
    }).observe(document, { subtree: true, childList: true });
  }, PROPS);
}

const used = (page: Page, prop: string) => page.evaluate((p) => window.__props[p] ?? 0, prop);
/** Every prop is gone again. */
const cleared = (page: Page) => expect.poll(() => page.evaluate((props) => document.querySelectorAll(props.map((p) => `.${p}`).join()).length, PROPS)).toBe(0);
/** Only what a phone's graphics chip can move by itself. */
async function onlyCheapMoves(page: Page): Promise<void> {
  const moved = await page.evaluate(() => [...new Set(window.__moved)]);
  expect(moved.filter((p) => !["transform", "opacity", "offset", "easing", "strokeDashoffset", "strokeDasharray"].includes(p))).toEqual([]);
}

/** Five favorites with photos, on this week and in another order on the next. It is Tuesday. */
async function open(page: Page, o: { plan?: boolean } = {}): Promise<void> {
  await routeFoodImages(page, { wide: /wide/ });
  await pinToday(page, "tue");
  await watch(page);
  const email = await createHousehold(page, "moments");
  const meals = [falafel, jambalaya, pilaf, soup, chili];
  const ids = await seedFavorites(email, meals.map((meal) => ({ meal, minutes: 30, steps: STEPS })));
  const sb = await clientFor(email);
  const list = meals.map((m) => ids[m.name]);
  for (const [i, id] of list.entries()) {
    const { error } = await sb.from("meals").update({ photo_url: `https://images.example.test/wide-${i}.jpg`, photo_width: 800 }).eq("id", id);
    if (error) throw error;
  }
  const h = (await getMyHousehold(sb))!;
  if (o.plan !== false) {
    const start = weekStartFor(new Date(), h.week_start as Day, h.time_zone);
    const now = await getOrCreateWeek(sb, h.id, start);
    const next = await getOrCreateWeek(sb, h.id, addDays(start, 7));
    for (const [i, d] of (["mon", "tue", "wed", "thu", "fri"] as Day[]).entries()) {
      await setWeekMeal(sb, now.id, d, "dinner", list[i]);
      await setWeekMeal(sb, next.id, d, "dinner", list[(i + 3) % 5]);
    }
  }
}

async function openWeek(page: Page): Promise<void> {
  await open(page);
  await page.goto("/week");
  await expect(page.getByTestId("tonight-name")).toHaveText(jambalaya.name);
  await expect(page.getByTestId("tonight-photo").locator('[data-photo-state="ready"], [data-photo-state="ready"] img').first()).toBeVisible();
}

const gotIt = (page: Page) => page.getByRole("region", { name: /^Got it, \d+$/ }).getByRole("checkbox");
const week = (page: Page, name: "This week" | "Next week") => page.getByTestId("week-switch").getByRole("link", { name });

test("the week turns: the old photo goes under the new one, and back again at once", async ({ page }) => {
  await openWeek(page);
  await week(page, "Next week").click();
  await expect(page.getByTestId("tonight-name")).toHaveText(soup.name);
  await expect.poll(() => used(page, "bk-under")).toBe(1);
  // Turned back while it may still be moving.
  await week(page, "This week").click();
  await expect(page.getByTestId("tonight-name")).toHaveText(jambalaya.name);
  await cleared(page);
  await onlyCheapMoves(page);
});

test("a week with nothing planned turns too, and only the new week's words can be found", async ({ page }) => {
  await open(page, { plan: false });
  await page.goto("/week");
  await expect(page.getByTestId("tonight-name")).toHaveText("Nothing planned tonight");
  // Read at the very moment the old page slides under the new one.
  await page.evaluate(() => {
    const w = window as unknown as { __names?: number };
    new MutationObserver(() => {
      if (document.querySelector(".bk-under")) w.__names ??= document.querySelectorAll('[data-testid="tonight-name"]').length;
    }).observe(document, { subtree: true, childList: true });
  });
  await week(page, "Next week").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __names?: number }).__names)).toBe(1);
  await expect(page.getByTestId("tonight-name")).toHaveText("Next week is open");
  await cleared(page);
});

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, release = true): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await touch("touchStart", from.x, from.y);
  for (let i = 1; i <= 12; i++) {
    await touch("touchMove", from.x + (by.x * i) / 12, from.y + (by.y * i) / 12);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120); // held still, so only the distance decides
  const up = async () => void (await touch("touchEnd"));
  if (release) await up();
  return up;
}

test("the week turns under a finger, or goes back when let go early (pixel-7 only)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "pixel-7", "CDP touch input is Chromium only");
  await openWeek(page);
  await drag(page, { x: 300, y: 260 }, { x: -60, y: 0 });
  await cleared(page);
  await expect(page.getByTestId("tonight-name")).toHaveText(jambalaya.name);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await drag(page, { x: 340, y: 260 }, { x: -220, y: 0 });
  await expect(page.getByTestId("tonight-name")).toHaveText(soup.name);
  await cleared(page);
});

test("a dinner's page goes back to the week when it is pulled down (pixel-7 only)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "pixel-7", "CDP touch input is Chromium only");
  await openWeek(page);
  await page.getByRole("button", { name: "Open the recipe" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: jambalaya.name })).toBeVisible();
  expect(await used(page, "bk-slip")).toBeGreaterThan(0);
  await cleared(page);
  await drag(page, { x: 200, y: 120 }, { x: 0, y: 60 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(450); // back in its place
  await drag(page, { x: 200, y: 120 }, { x: 0, y: 170 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("tonight-name")).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("*")].filter((el) => el.style?.getPropertyValue("view-transition-name")).length)).toBe(0);
});

test("building the list: the dinners hop in, the first item can be ticked at once, and the last one ends it", async ({ page }) => {
  test.slow();
  await openWeek(page);
  await page.getByRole("link", { name: "Build shopping list" }).click();
  const boxes = page.getByTestId("list-group").getByRole("checkbox");
  await boxes.first().click();
  await expect(gotIt(page)).toHaveCount(1);
  expect(await used(page, "bk-loose")).toBe(5);
  expect(await used(page, "bk-slip")).toBeGreaterThan(0);
  await cleared(page);

  for (let n = await boxes.count(); n > 0; n--) {
    await boxes.first().click();
    await expect(boxes).toHaveCount(n - 1);
  }
  await expect(page.getByTestId("list-done").getByRole("status")).toHaveText(/^That’s everything/);
  await expect(page.getByTestId("list-done").locator("[data-photo-state]")).toHaveCount(5);
  await cleared(page);
  await onlyCheapMoves(page);
  // One put back, and the list is a list again.
  await gotIt(page).first().click();
  await expect(page.getByTestId("list-done")).toHaveCount(0);
});

test("cooking: fast taps end on the right step, with its words whole", async ({ page }) => {
  await openWeek(page);
  await page.getByRole("button", { name: "Open the recipe" }).click();
  await page.getByRole("link", { name: "Start cooking" }).click();
  await page.getByRole("button", { name: "Start with step 1" }).click();
  await expect(page.getByText(STEPS[0], { exact: true })).toBeVisible();
  const next = page.getByRole("button", { name: "Next step" });
  await next.click();
  await next.click();
  await cleared(page);
  await expect(page.getByText(STEPS[2], { exact: true })).toBeVisible();
  await expect(page.getByText(STEPS[1], { exact: true })).toHaveCount(0);
  await onlyCheapMoves(page);
});

test("a favorite hops to the week, and its button says so for a moment", async ({ page }) => {
  await open(page, { plan: false });
  await page.goto("/favorites");
  const row = page.getByTestId("favorite-row").first();
  await expect(row.locator('[data-photo-state="ready"]').first()).toBeVisible();
  await row.getByRole("button").last().click();
  await expect(page.getByText(/^Added .* to /).first()).toBeVisible();
  await expect.poll(() => used(page, "bk-loose")).toBe(1);
  await cleared(page);
  await onlyCheapMoves(page);
});

test("less motion: no photo travels and no word moves, and everything still works", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWeek(page);
  await week(page, "Next week").click();
  await expect(page.getByTestId("tonight-name")).toHaveText(soup.name);
  await week(page, "This week").click();
  await expect(page.getByTestId("tonight-name")).toHaveText(jambalaya.name);
  await page.getByRole("link", { name: "Build shopping list" }).click();
  const boxes = page.getByTestId("list-group").getByRole("checkbox");
  await boxes.first().click();
  await expect(gotIt(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.__props)).toEqual({});
  expect(await page.evaluate(() => window.__moved.filter((p) => p === "transform"))).toEqual([]);
});
