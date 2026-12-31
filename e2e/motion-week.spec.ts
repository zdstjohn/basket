import { expect, test, type Page } from "@playwright/test";
import { createHousehold } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { addFromSearch, seedDinnerOnDay } from "./helpers/flows-a";
import { noonLosAngeles, pinToday } from "./helpers/clock";
import { dinnerDate, weekStartFor } from "../lib/domain/weeks";
import { nightOf, openEarlier } from "./helpers/week";

// The service worker would let image requests skip page.route on WebKit.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page, { wide: /wide\.jpg/ });
});

declare global {
  interface Window {
    __log: string[];
    __anim: string[][];
    __vt: number;
  }
}

/**
 * Logs every bk-* class that is added to or removed from an element (and every element that arrives with one), in the
 * order it happened, so a test reads order from the log and never from a timer. "DOUBLE" marks an element that carries
 * two of bk-reveal, bk-settle and bk-fade-in at once. Also counts view transitions and records what each animate() moves.
 */
async function watch(page: Page, opts: { noViewTransitions?: boolean } = {}): Promise<void> {
  await page.addInitScript((noVT) => {
    window.__log = [];
    window.__anim = [];
    window.__vt = 0;
    if (noVT) {
      delete (Document.prototype as { startViewTransition?: unknown }).startViewTransition;
    } else if (typeof document.startViewTransition === "function") {
      const real = document.startViewTransition.bind(document);
      document.startViewTransition = ((cb: () => void) => {
        window.__vt++;
        return real(cb);
      }) as typeof document.startViewTransition;
    }
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
      const list = Array.isArray(frames) ? frames : [];
      window.__anim.push([...new Set(list.flatMap((f) => Object.keys(f)))]);
      return animate.call(this, frames, options);
    } as typeof Element.prototype.animate;

    const ENTRANCES = ["bk-reveal", "bk-settle", "bk-fade-in"];
    const name = (el: Element) => el.getAttribute("data-testid") ?? el.tagName.toLowerCase();
    // An element that arrives already classed is seen twice (as a new node and as a class change): log each class once.
    const active = new WeakMap<Element, Set<string>>();
    const note = (el: Element, sign: string, cls: string) => {
      const seen = active.get(el) ?? new Set<string>();
      active.set(el, seen);
      if (sign === "+" ? seen.has(cls) : !seen.has(cls)) return;
      if (sign === "+") seen.add(cls);
      else seen.delete(cls);
      const step = (el as HTMLElement).style?.getPropertyValue("--i");
      window.__log.push(`${sign}${cls} ${name(el)}${step ? ` i=${step}` : ""}`);
      if (ENTRANCES.filter((c) => el.classList.contains(c)).length > 1) window.__log.push(`DOUBLE ${name(el)}`);
    };
    const classesOf = (el: Element) => [...el.classList].filter((c) => c.startsWith("bk-") && c !== "bk-gutter" && c !== "bk-press");
    const start = () => {
      new MutationObserver((records) => {
        for (const r of records) {
          if (r.type === "childList") {
            r.addedNodes.forEach((n) => {
              if (!(n instanceof Element)) return;
              for (const el of [n, ...n.querySelectorAll("*")]) for (const c of classesOf(el)) note(el, "+", c);
            });
          } else if (r.type === "attributes" && r.attributeName === "class") {
            const before = new Set((r.oldValue ?? "").split(/\s+/));
            const el = r.target as Element;
            const now = new Set(classesOf(el));
            for (const c of now) if (!before.has(c)) note(el, "+", c);
            for (const c of before) if (c.startsWith("bk-") && !el.classList.contains(c)) note(el, "-", c);
          }
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
    };
    // From the very first element: the week is drawn in the page itself, before DOMContentLoaded.
    start();
  }, !!opts.noViewTransitions);
}

const log = (page: Page) => page.evaluate(() => window.__log.slice());
const tileOf = (page: Page, day: string) => nightOf(page, day).getByRole("button").first();
const noDoubles = async (page: Page) => expect((await log(page)).filter((l) => l.startsWith("DOUBLE"))).toEqual([]);
/** Elements still carrying a view-transition-name: none may be left behind once a transition is over. */
const namedElements = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[style]")].filter((el) => el.style.viewTransitionName !== "").length);

async function twoDinners(page: Page): Promise<string> {
  const email = await createHousehold(page);
  await seedDinnerOnDay(email, "mon", { name: "Monday soup" });
  await seedDinnerOnDay(email, "thu", { name: "Thursday soup" });
  return email;
}

test("the week reveals once on open and not again after a sheet", async ({ page }) => {
  await watch(page);
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  await expect(nightOf(page, "thu")).toBeVisible();

  // Every pinboard item reveals, in the order the board reads, one step apart.
  // (The server draws the nights by its own clock, not the pinned one, so only the rows as they ended up are read.)
  await expect(page.locator('[data-testid^="day-row-"]')).toHaveCount(3);
  const order = await page.locator('[data-testid^="day-row-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")!));
  const steps = async () => {
    const last = new Map((await log(page)).flatMap((l) => /^\+bk-reveal (day-row-\S+) i=(\d+)$/.exec(l) ?? []).flatMap((x, i, all) => (i % 3 === 0 ? [[all[i + 1], Number(all[i + 2])] as const] : [])));
    return order.map((id) => last.get(id));
  };
  await expect.poll(steps).toEqual(order.map((_, i) => i));
  // Each one lets go of the class when it is done, so a later entrance never meets it.
  await expect.poll(async () => (await log(page)).filter((l) => l.startsWith("-bk-reveal")).length).toBeGreaterThanOrEqual(3);

  const before = (await log(page)).filter((l) => l.startsWith("+bk-reveal")).length;
  await tileOf(page, "thu").click();
  await expect(page.getByRole("dialog", { name: "Thursday soup" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 200));
  expect((await log(page)).filter((l) => l.startsWith("+bk-reveal")).length).toBe(before);
  await noDoubles(page);
});

test("a tap during the reveal opens the dinner", async ({ page }) => {
  await watch(page);
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  // The click is dispatched, not performed: a performed click would wait for the moving tile to hold still.
  await tileOf(page, "thu").dispatchEvent("click");
  await expect(page.getByRole("dialog", { name: "Thursday soup" })).toBeVisible();
});

test("a tap on Close 50 ms after a tile tap closes the sheet", async ({ page }) => {
  await watch(page);
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  await expect(nightOf(page, "thu")).toBeVisible();
  await tileOf(page, "thu").dispatchEvent("click");
  const close = page.getByRole("dialog").getByRole("button", { name: "Close" });
  await close.waitFor({ state: "attached" });
  await page.waitForTimeout(50);
  await close.dispatchEvent("click");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The tile takes taps again, and nothing keeps a transition name.
  await expect.poll(() => namedElements(page)).toBe(0);
  await tileOf(page, "thu").dispatchEvent("click");
  await expect(page.getByRole("dialog", { name: "Thursday soup" })).toBeVisible();
});

test("a double tap on a tile opens one sheet and leaves no transition name behind", async ({ page }) => {
  await watch(page);
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  await expect(nightOf(page, "thu")).toBeVisible();
  const tile = tileOf(page, "thu");
  await tile.dispatchEvent("click");
  await tile.dispatchEvent("click");
  await expect(page.getByRole("dialog", { name: "Thursday soup" })).toHaveCount(1);
  await expect.poll(() => namedElements(page)).toBe(0);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).dispatchEvent("click");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => namedElements(page)).toBe(0);
});

test("adding a dinner settles its tile", async ({ page }) => {
  await watch(page);
  await createHousehold(page);
  await page.clock.install({ time: noonLosAngeles(dinnerDate(weekStartFor(new Date(), "sun", "America/Los_Angeles"), "wed")) });
  await addFromSearch(page, { day: "fri", query: "tacos", pick: "Chicken tacos · Allrecipes" });
  await expect(nightOf(page, "fri")).toContainText("Chicken tacos");

  await expect.poll(async () => (await log(page)).some((l) => l.startsWith("+bk-settle day-row-fri"))).toBe(true);
  await page.clock.runFor(600);
  await expect.poll(async () => (await log(page)).some((l) => l.startsWith("-bk-settle day-row-fri"))).toBe(true);
  const lines = await log(page);
  expect(lines.findIndex((l) => l.startsWith("+bk-settle day-row-fri"))).toBeLessThan(lines.findIndex((l) => l.startsWith("-bk-settle day-row-fri")));
  // Only the new tile settles.
  expect(lines.filter((l) => l.startsWith("+bk-settle")).map((l) => l.split(" ")[1])).toEqual(["day-row-fri"]);
  await noDoubles(page);
});

test("the week total rolls when a dinner is added", async ({ page }) => {
  await watch(page);
  await createHousehold(page);
  await addFromSearch(page, { day: "fri", query: "tacos", pick: "Chicken tacos · Allrecipes" });
  await expect.poll(async () => (await log(page)).some((l) => l.startsWith("+bk-roll"))).toBe(true);
  await expect(page.getByTestId("week-total")).not.toHaveText("$0.00");
});

test("reduced motion: 120 ms fades, no travel", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watch(page);
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  await expect(nightOf(page, "thu")).toBeVisible();

  const tokens = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "bk-reveal";
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const out = { duration: style.animationDuration, move: getComputedStyle(document.documentElement).getPropertyValue("--bk-move").trim() };
    probe.remove();
    return out;
  });
  expect(tokens.duration).toBe("0.12s");
  expect(tokens.move).toBe("0");

  // Opening a dinner: no view transition (the photo does not travel), and the sheet only fades.
  await page.evaluate(() => {
    window.__vt = 0;
    window.__anim = [];
  });
  await tileOf(page, "thu").click();
  await expect(page.getByRole("dialog", { name: "Thursday soup" })).toBeVisible();
  expect(await page.evaluate(() => window.__vt)).toBe(0);
  const moved = await page.evaluate(() => window.__anim.flat());
  expect(moved).toContain("opacity");
  expect(moved).not.toContain("transform");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await namedElements(page)).toBe(0);
});

test("without view transitions a tile still opens and closes", async ({ page }) => {
  await watch(page, { noViewTransitions: true });
  await pinToday(page, "wed");
  await twoDinners(page);
  await page.goto("/week");
  expect(await page.evaluate(() => typeof document.startViewTransition)).toBe("undefined");
  await tileOf(page, "thu").click();
  const sheet = page.getByRole("dialog", { name: "Thursday soup" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openEarlier(page);
  await tileOf(page, "mon").click();
  await expect(page.getByRole("dialog", { name: "Monday soup" })).toBeVisible();
});

/** A household with Chicken tacos (it has ingredients) on Thursday, its sheet open. */
async function openTacos(page: Page) {
  await pinToday(page, "wed");
  await createHousehold(page);
  await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
  await tileOf(page, "thu").click();
  const sheet = page.getByRole("dialog", { name: "Chicken tacos" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** The first food in the sheet, with its amount. */
const firstLine = async (sheet: ReturnType<Page["getByRole"]>) =>
  (await sheet.getByRole("region", { name: "What you need" }).getByRole("listitem").first().innerText()).trim();

test("the dinner sheet lists ingredients scaled for the household", async ({ page }) => {
  const sheet = await openTacos(page);
  await expect(sheet.getByRole("heading", { name: "What you need" })).toBeVisible();
  await expect(sheet.getByText("For your family of five")).toBeVisible();
  const rows = sheet.getByRole("region", { name: "What you need" }).getByRole("listitem");
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(rows.first()).not.toBeEmpty();
  // The name is the dinner's, in the display face, and the sheet has a named Close.
  await expect(sheet.getByRole("heading", { name: "Chicken tacos", level: 2 })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Close" })).toHaveCount(1);
});

test("cooking double, the sheet scales to the override", async ({ page }) => {
  // Phase (b) replaced the leftovers stepper with Cook double: the doubled amount is the override the sheet scales to.
  const sheet = await openTacos(page);
  const base = await firstLine(sheet);
  expect(base).toMatch(/11 oz/);
  await sheet.getByRole("button", { name: "Cook double" }).click();
  await sheet.getByTestId("night-picker").locator("label", { hasText: "No set night" }).click();
  await sheet.getByTestId("night-picker").getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(sheet.getByTestId("cook-double")).toContainText("Cooking double");
  await expect(sheet.getByText("Scaled to 7.6 servings")).toBeVisible();
  expect(await firstLine(sheet)).not.toBe(base);
  await sheet.getByTestId("cook-double").getByRole("button", { name: "Change" }).click();
  await sheet.getByRole("button", { name: "Back to the usual amount" }).click();
  await expect(sheet.getByRole("button", { name: "Cook double" })).toBeVisible();
  await expect(sheet.getByText("For your family of five")).toBeVisible();
  expect(await firstLine(sheet)).toBe(base);
});

test("a small photo is a tile in the sheet, not a stretched hero", async ({ page }) => {
  await pinToday(page, "wed");
  const email = await createHousehold(page);
  await seedDinnerOnDay(email, "thu", { name: "Small photo soup", photoUrl: "https://images.example.test/small.jpg", width: 400 });
  await seedDinnerOnDay(email, "fri", { name: "Wide photo soup", photoUrl: "https://images.example.test/wide.jpg", width: 800 });
  await page.goto("/week");
  const ratioAndWidth = async () => {
    const panel = (await page.getByTestId("sheet-panel").boundingBox())!;
    const photo = (await page.locator("[data-sheet-photo] [data-photo-state]").boundingBox())!;
    return { ratio: photo.width / photo.height, share: photo.height / page.viewportSize()!.height, inset: panel.width - photo.width };
  };

  await tileOf(page, "thu").click();
  await expect(page.getByRole("dialog", { name: "Small photo soup" })).toBeVisible();
  const small = await ratioAndWidth();
  expect(Math.abs(small.ratio - 1.6)).toBeLessThan(0.03); // the 8:5 tile crop
  expect(small.inset).toBeGreaterThanOrEqual(31); // inside the gutter
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await tileOf(page, "fri").click();
  await expect(page.getByRole("dialog", { name: "Wide photo soup" })).toBeVisible();
  const wide = await ratioAndWidth();
  expect(Math.abs(wide.share - 0.332)).toBeLessThan(0.01); // the hero takes a third of a phone's height
  expect(wide.inset).toBeLessThan(1); // edge to edge
});
