import { expect, test, type Page } from "@playwright/test";
import { contrastRatio } from "../lib/design/contrast";
import { signInAs, uniqueEmail } from "./helpers/auth";
import { audit, measureShell, textPairs } from "./helpers/audit";
import { addFromSearch } from "./helpers/flows-a";
import { routeFoodImages } from "./helpers/fixtures";
import { chooseStore, openReview, planTacos } from "./helpers/fred-meyer";
import { pinToday } from "./helpers/clock";
import { createHousehold } from "./helpers/household";
import { applyInsets, setInsets, setLook } from "./helpers/look";
import { SCREENS, type Screen } from "./screens";
import { nightOf } from "./helpers/week";

const MIN_CONTRAST = 4.5;

const VARIANTS = [
  { name: "light", look: "light", insets: null },
  { name: "dark", look: "dark", insets: null },
  { name: "light, iPhone 17 insets", look: "light", insets: [62, 34] },
  { name: "light, Pixel 7 gesture insets", look: "light", insets: [28, 24] },
  // iPad portrait, iPad landscape and a laptop (docs/superpowers/specs/2026-12-15-wide-screens-design.md).
  { name: "light, iPad portrait", look: "light", insets: null, viewport: { width: 820, height: 1180 } },
  { name: "light, iPad landscape", look: "light", insets: null, viewport: { width: 1180, height: 820 } },
  { name: "light, laptop", look: "light", insets: null, viewport: { width: 1440, height: 900 } },
] as const;

test.beforeEach(async ({ page }) => {
  await pinToday(page, "sun");
  await routeFoodImages(page);
});

for (const variant of VARIANTS) {
  test(`layout (${variant.name}): every screen fits, taps are 44px, nothing hides under the nav, text has contrast`, async ({
    page,
    context,
  }, testInfo) => {
    // One test audits every screen in turn. On iphone-17 a phone size takes about 50 s, an iPad 80 s and a laptop 90 s or
    // more (GitHub's runners draw the big photos in software), so the limit leaves room for a slow runner.
    test.setTimeout(180_000);
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    const tag = variant.name.replace(/[^a-z0-9]+/gi, "-");
    if ("viewport" in variant) await page.setViewportSize(variant.viewport);
    await setLook(page, variant.look);
    if (variant.insets) await setInsets(page, variant.insets[0], variant.insets[1]);
    await createHousehold(page, "layout");

    // Put a planned meal on the week so the list and week screens have real content, and a Fred Meyer store so the review screen opens.
    await chooseStore(page);
    await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });

    const found: string[] = [];
    const visit = async (screen: Screen) => {
      await page.goto(screen.path);
      await page.waitForLoadState("networkidle");
      // The pinned day differs from the server's, so React draws <html> afresh and drops the test's insets: set them again.
      if (variant.insets) await applyInsets(page, variant.insets[0], variant.insets[1]);
      await screen.setup?.(page);
      // The week's open reveal moves each tile 8 px for 240 ms; measure where they rest (after any setup that landed on the week).
      if (screen.path === "/week") await page.locator('[data-testid^="day-row-"]').first().waitFor();
      // Transitions too: a button tapped in the setup is still springing back from its press (scale 0.97) for 370 ms.
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => (a instanceof CSSAnimation || a instanceof CSSTransition) && a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => undefined)),
        ),
      );
      const where = `${screen.path}`;

      for (const p of await audit(page)) found.push(`${where}: ${p.what}: ${p.detail}`);

      // The shell: the first heading clears the top inset, the tab bar clears the bottom inset and ends at the screen's edge.
      const shell = await measureShell(page);
      if (variant.insets) {
        if (shell.insetTop !== variant.insets[0] || shell.insetBottom !== variant.insets[1]) {
          found.push(`${where}: insets are ${shell.insetTop}/${shell.insetBottom}, expected ${variant.insets.join("/")}`);
        }
      }
      if (shell.h1Top === null) found.push(`${where}: no h1`);
      else if (shell.h1Top < shell.insetTop - 0.5) found.push(`${where}: h1 starts at ${shell.h1Top}, above the top inset ${shell.insetTop}`);
      if (shell.nav && !shell.nav.top) {
        if (shell.nav.paddingBottom < shell.insetBottom - 0.5) {
          found.push(`${where}: nav bottom padding ${shell.nav.paddingBottom} is under the bottom inset ${shell.insetBottom}`);
        }
        if (Math.abs(shell.nav.bottom - shell.innerHeight) > 1) {
          found.push(`${where}: nav ends at ${shell.nav.bottom}, not at ${shell.innerHeight} (the screen bottom)`);
        }
      }

      // Text contrast (the ratios use the real contrastRatio, not a copy of the maths).
      const { pairs, skipped } = await textPairs(page);
      const weak = pairs.map((p) => ({ ...p, ratio: contrastRatio(p.fg, p.bg) })).filter((p) => p.ratio < MIN_CONTRAST);
      // Text that cannot be measured (an image or gradient behind it included) must sit inside a data-on-photo container
      // (which the audit skips, and which only allowlisted components may set) or it fails.
      const unmeasured = skipped;
      for (const p of weak) found.push(`${where}: contrast ${p.ratio.toFixed(2)} for "${p.text}" (${p.fg} on ${p.bg})`);
      for (const k of unmeasured) found.push(`${where}: contrast not measurable for "${k.text}": ${k.reason}`);
      await page.screenshot({ path: `${shots}/layout-${screen.name}-${tag}.png`, fullPage: true });
    };

    for (const screen of SCREENS.filter((s) => !s.signedOut && !s.fresh)) await visit(screen);

    // A signed-in person with no household yet, then no one at all.
    await context.clearCookies();
    await signInAs(page, uniqueEmail("layout-fresh"));
    for (const screen of SCREENS.filter((s) => s.fresh)) await visit(screen);
    await context.clearCookies();
    for (const screen of SCREENS.filter((s) => s.signedOut)) await visit(screen);

    expect(found, found.join("\n")).toEqual([]);
  });
}

test("review screen: no sideways scroll at 360, 402 and 412, and the send button sits above the nav", async ({ page }) => {
  await createHousehold(page, "layoutreview");
  await chooseStore(page);
  await planTacos(page);
  await openReview(page);
  await expect(page.getByTestId("review-line").first()).toBeVisible();
  for (const width of [360, 402, 412]) {
    await page.setViewportSize({ width, height: 800 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(wide, `sideways scroll at ${width}`).toBe(false);
    const send = await page.getByTestId("send-cart").boundingBox();
    const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    expect(send && nav && send.y + send.height <= nav.y + 0.5, `send button above the nav at ${width}`).toBe(true);
  }
});

test("the audit still fails a control that is off screen inside a vertical scroller", async ({ page }) => {
  await page.setContent(
    `<div style="height:200px;overflow-y:auto"><button style="margin-left:2000px;min-width:44px;min-height:44px">Out</button></div>`,
  );
  const problems = await audit(page);
  expect(problems.map((p) => p.what)).toContain("target off screen sideways");
});

/** Every control inside the open dialog is a full-size tap target that stays on screen. */
async function dialogProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const dialog = document.querySelector("dialog[open]");
    if (!dialog) return ["no dialog open"];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push("horizontal scroll");
    if (dialog.scrollWidth > dialog.clientWidth + 1) out.push("dialog scrolls sideways");
    for (const el of dialog.querySelectorAll<HTMLElement>("button, a, label")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const name = `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      if (r.width < 44 || r.height < 44) out.push(`${name} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${name} is off screen sideways`);
    }
    return out;
  });
}

test("layout: the cook double picker and the leftovers sheet fit", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  await createHousehold(page, "layout-leftovers");
  await addFromSearch(page, { day: "wed", query: "tacos", pick: "Chicken tacos · Allrecipes" });

  await nightOf(page, "wed").getByRole("button").click();
  // The photo grows into the sheet first, so wait for the dialog before measuring it.
  await expect(page.getByRole("button", { name: "Cook double" })).toBeVisible();
  expect(await dialogProblems(page), "meal sheet").toEqual([]);
  await page.getByRole("button", { name: "Cook double" }).click();
  await expect(page.getByTestId("night-picker")).toBeVisible();
  expect(await dialogProblems(page), "picker").toEqual([]);
  await page.screenshot({ path: `${shots}/layout-leftovers-picker.png` });
  await page.getByTestId("night-picker").locator("label", { hasText: "Friday" }).click();
  await page.getByTestId("night-picker").getByRole("button", { name: "Cook double", exact: true }).click();
  await expect(page.getByTestId("cook-double")).toContainText("Leftovers on Friday");
  expect(await dialogProblems(page), "meal sheet with the done box").toEqual([]);
  await page.getByRole("button", { name: "Close" }).click();

  await nightOf(page, "fri").getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Nothing to buy for Friday");
  expect(await dialogProblems(page), "leftovers sheet").toEqual([]);
  await page.screenshot({ path: `${shots}/layout-leftovers-sheet.png` });
  await page.getByRole("button", { name: "Move to another night" }).click();
  await expect(page.getByTestId("night-picker")).toBeVisible();
  expect(await dialogProblems(page), "move picker").toEqual([]);
});
