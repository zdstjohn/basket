import { expect, test } from "@playwright/test";
import { openHousehold } from "./helpers/open-household";
import { createHousehold } from "./helpers/household";
import { audit } from "./helpers/audit";
import { openBasic, seedLunchbox } from "./helpers/basics";
import { setLook } from "./helpers/look";
import { routeFoodImages } from "./helpers/fixtures";
import { LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from "../lib/domain/basic-picks";
import { clientFor } from "./helpers/db";
import { planTacos } from "./helpers/fred-meyer";

test("the tab bar draws only Lucide icons", async ({ page }) => {
  await createHousehold(page, "a11y-nav");
  // The shown menu: the bottom bar here (the side menu is display:none below laptop size).
  const nav = page.locator('nav[aria-label="Main"]:visible');
  await expect(nav.locator("svg.lucide")).toHaveCount(4);
  await expect(nav.locator("svg:not(.lucide)")).toHaveCount(0);
});

// Every tab says where you are in the browser's title and the screen reader's page name.
test("document.title differs between the four tabs", async ({ page }) => {
  await createHousehold(page, "a11y-title");
  const nav = page.getByRole("navigation", { name: "Main" });
  const titles: string[] = [];
  for (const [name, url] of [
    ["Week", /\/week$/],
    ["Recipes", /\/favorites$/],
    ["List", /\/list$/],
    ["Household", /\/household$/],
  ] as const) {
    await nav.getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    titles.push(await page.title());
  }
  expect(new Set(titles).size).toBe(4);
});

// Safeway (INSTACART_FAKE=1): the fourth store tab and Instacart's button are reachable and named.
test("the Safeway tab is reachable by keyboard", async ({ page }) => {
  const email = await createHousehold(page, "a11y-safeway");
  // A store has a tab once something comes from it.
  await planTacos(page);
  const sb = await clientFor(email);
  expect((await sb.from("households").update({ category_store: { produce: "safeway" } }).not("id", "is", null)).error).toBeNull();
  await page.goto("/list?store=safeway");
  const tablist = page.getByRole("tablist", { name: "Stores" });
  await expect(tablist.getByRole("tab")).toHaveCount(2);
  const safeway = tablist.getByRole("tab", { name: /^Safeway/ });
  await expect(safeway).toHaveAttribute("aria-selected", "true");
  await safeway.focus();
  await page.keyboard.press("Home");
  await expect(tablist.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(safeway).toHaveAttribute("aria-selected", "true");
  await expect(safeway).toBeFocused();
});

// Breakfasts and lunchboxes (phase h): the section, the editor, the week card and the school-days sheet, in both looks, through the layout audit.
for (const look of ["light", "dark"] as const) {
  test(`breakfasts and lunchboxes pass the layout audit (${look})`, async ({ page }) => {
    await routeFoodImages(page);
    await setLook(page, look);
    const email = await createHousehold(page, `a11y-basics-${look}`);
    await seedLunchbox(email, "Son", [LUNCH_MAINS[0], LUNCH_MAINS[1], LUNCH_SIDES[0], LUNCH_SNACKS[0]]);
    const found: string[] = [];
    // A sheet scrolls inside the page, so "content under the nav" is judged only on the screens themselves.
    const check = async (where: string, sheet = false) => {
      // A sheet grows in; measure where its controls rest.
      if (sheet) await page.waitForTimeout(600);
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => (a instanceof CSSAnimation || a instanceof CSSTransition) && a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => undefined)),
        ),
      );
      for (const p of await audit(page)) if (!(sheet && p.what === "content under the nav or bottom edge")) found.push(`${where}: ${p.what}: ${p.detail}`);
    };

    await openHousehold(page);
    await expect(page.getByTestId("basics-row").filter({ hasText: "Son’s lunchbox" })).toContainText("Mon to Fri");
    await check("section");
    await openBasic(page, "Son’s lunchbox");
    await check("editor", true);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/week");
    await expect(page.getByTestId("basics-card")).toContainText("5 lunchboxes");
    await check("card");
    await page.getByTestId("basics-card").getByRole("button", { name: "Change" }).click();
    await expect(page.getByRole("dialog", { name: "School days this week" })).toBeVisible();
    await check("school-days sheet", true);
    expect(found).toEqual([]);
  });
}
