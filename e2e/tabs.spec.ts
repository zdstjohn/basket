import { expect, test, type Page } from "@playwright/test";
import { clientFor } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { seedDinnerOnDay } from "./helpers/flows-a";
import { createHousehold } from "./helpers/household";
import { getMyHousehold } from "../lib/db/queries/household";

/* The four tabs are on the phone before they are tapped (components/TabsReady.tsx). */
test.use({ serviceWorkers: "block" });

const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
const TABS = [["Recipes", "/favorites"], ["List", "/list"], ["Household", "/household"], ["Week", "/week"]] as const;

/** A new household on its Week, once the other three tabs have been fetched whole. */
async function readyHousehold(page: Page): Promise<string> {
  const here = new Set<string>();
  page.on("requestfinished", (r) => {
    const url = new URL(r.url());
    if (url.searchParams.has("_rsc") && !r.headers()["next-router-segment-prefetch"]) here.add(url.pathname);
  });
  await routeFoodImages(page);
  const email = await createHousehold(page);
  await seedDinnerOnDay(email, "sat", { name: "Saturday soup" }); // the week says its budget once a dinner is planned
  here.clear();
  await page.reload();
  await expect.poll(() => ["/favorites", "/list", "/household"].filter((p) => !here.has(p)), { timeout: 15_000 }).toEqual([]);
  await page.waitForLoadState("networkidle");
  return email;
}

const openBudget = (page: Page) => page.getByRole("button", { name: /^Weekly budget/ }).click();
const budget = (page: Page) => page.getByRole("textbox", { name: "Weekly budget target" });

test("every tab opens while the server gives no answer at all", async ({ page }) => {
  await readyHousehold(page);
  await page.route(/[?&]_rsc=/, () => {}); // asked, never answered
  for (const [name, path] of [...TABS, ...TABS]) {
    await tab(page, name).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 2000 });
    await expect(tab(page, name)).toHaveAttribute("aria-current", "page");
  }
});

test("a budget changed here is the budget on every tab, and back on Household", async ({ page }) => {
  await readyHousehold(page);
  await tab(page, "Household").click();
  await openBudget(page);
  const box = budget(page);
  await box.fill("$321");
  await box.blur();
  await expect(page.getByText("Saved", { exact: false }).first()).toBeVisible();
  await tab(page, "Week").click();
  await expect(page.getByRole("region", { name: "Budget" })).toContainText("$321");
  await tab(page, "Household").click();
  await openBudget(page);
  await expect(box).toHaveValue(/321/);
});

test("a budget changed on another phone reaches the tabs that are already here", async ({ page }) => {
  const email = await readyHousehold(page);
  await page.waitForTimeout(2500); // the live connection is listening
  const sb = await clientFor(email);
  const home = (await getMyHousehold(sb))!;
  const { error } = await sb.from("households").update({ budget_cents: 43200 }).eq("id", home.id);
  expect(error).toBeNull();
  await expect(page.getByRole("region", { name: "Budget" })).toContainText("$432");
  await tab(page, "Household").click();
  await openBudget(page);
  await expect(budget(page)).toHaveValue(/432/);
});

test("a change made as the signal drops never loads the page again, and reaches the tabs once it is back", async ({ page }) => {
  await readyHousehold(page);
  await tab(page, "Household").click();
  await openBudget(page);
  await page.evaluate(() => ((window as unknown as { same: boolean }).same = true));
  let lost = 0;
  await page.route("http://localhost:3000/**", (route) => {
    const r = route.request();
    if (r.method() !== "POST" && !r.url().includes("_rsc=")) return route.continue();
    lost++;
    return route.abort("internetdisconnected");
  });
  await budget(page).fill("$654");
  await budget(page).blur();
  await expect.poll(() => lost).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
  await page.unrouteAll();
  await routeFoodImages(page);
  const back = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/household") && r.ok(), { timeout: 15_000 });
  await back;
  await tab(page, "Week").click();
  await expect(page.getByRole("region", { name: "Budget" })).toContainText("$654");
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
});
