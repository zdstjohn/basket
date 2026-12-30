import { expect, test, type Page } from "@playwright/test";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { chili, pilaf } from "../lib/fixtures/plan";
import { addDays } from "../lib/week/format";
import { getMyHousehold } from "../lib/db/queries/household";
import { getOrCreateWeek, setWeekMeal } from "../lib/db/queries/weeks";
import { weekStartFor, type Day } from "../lib/domain/weeks";

/* Going between screens (lib/motion/page-turn.ts), and names that move without the page moving round them. */
test.use({ serviceWorkers: "block" });

const HYPHENS = "One-pot creamy sun-dried tomato pasta with slow-roasted garlic";

declare global {
  interface Window {
    __blank: number;
    __turns: number;
    __names: Record<string, number[]>;
  }
}

/** Every frame: is there anything on the screen, and how tall is each dinner's name. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__blank = 0;
    window.__turns = 0;
    window.__names = {};
    let seen = false;
    let had = false;
    const look = () => {
      const main = document.querySelector("main");
      const leaf = document.querySelector(".bk-turn") !== null;
      const words = (main?.innerText ?? "").trim().length > 0;
      if (words) seen = true;
      if (seen && !words && !leaf) window.__blank++;
      if (leaf && !had) window.__turns++;
      had = leaf;
      const name = main?.querySelector<HTMLElement>('h2[data-testid="tonight-name"]');
      if (name) (window.__names[name.innerText.trim()] ??= []).push(Math.round(name.offsetHeight));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

async function household(page: Page): Promise<void> {
  await routeFoodImages(page, { wide: /wide/ });
  const email = await createHousehold(page, "page-turn");
  const ids = await seedFavorites(email, [{ meal: { ...pilaf, name: HYPHENS } }, { meal: chili }]);
  const sb = await clientFor(email);
  await sb.from("meals").update({ photo_url: "https://images.example.test/wide.jpg", photo_width: 1200 }).neq("name", "");
  const today = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(new Date()).toLowerCase() as Day;
  await planMeal(email, ids[HYPHENS], today);
  const h = (await getMyHousehold(sb))!;
  const next = await getOrCreateWeek(sb, h.id, addDays(weekStartFor(new Date(), h.week_start as Day, h.time_zone), 7));
  await setWeekMeal(sb, next.id, "mon", "dinner", ids[chili.name]);
}

const tab = (page: Page, name: string) => page.locator('nav[aria-label="Main"]:visible').getByRole("link", { name, exact: true });
const settled = (page: Page) => expect(page.locator(".bk-turn")).toHaveCount(0);

test("a tab turns the page: never a blank screen between the two, and nothing left behind", async ({ page }) => {
  await watch(page);
  await household(page);
  await page.goto("/week");
  await expect(page.getByTestId("tonight-name")).toHaveText(HYPHENS);
  for (const [name, path] of [["Favorites", "/favorites"], ["List", "/list"], ["Household", "/household"], ["Week", "/week"]] as const) {
    await tab(page, name).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await settled(page);
  }
  // Tapped again at once: the last tap wins, and only its screen is there.
  await tab(page, "List").click();
  await tab(page, "Favorites").click();
  await expect(page).toHaveURL(/\/favorites$/);
  await settled(page);
  await expect(page.locator("main")).toHaveCount(1);
  expect(await page.evaluate(() => window.__blank)).toBe(0);
  expect(await page.evaluate(() => window.__turns)).toBeGreaterThanOrEqual(4);
});

test("a name with hyphens keeps its lines while it moves", async ({ page }) => {
  await watch(page);
  await household(page);
  await page.goto("/week");
  await expect(page.getByTestId("tonight-name")).toHaveText(HYPHENS);
  await page.getByRole("link", { name: /Next week/ }).or(page.getByRole("button", { name: /Next week/ })).first().click();
  await expect(page.getByTestId("tonight-name")).toHaveText(chili.name);
  await page.getByRole("link", { name: /This week/ }).or(page.getByRole("button", { name: /This week/ })).first().click();
  await expect(page.getByTestId("tonight-name")).toHaveText(HYPHENS);
  await expect(page.locator(".bk-rising")).toHaveCount(0);
  await page.waitForTimeout(900);
  const heights = await page.evaluate((n) => [...new Set(window.__names[n])], HYPHENS);
  expect(heights).toHaveLength(1);
});

test("less motion: the next screen is simply there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watch(page);
  await household(page);
  await page.goto("/week");
  await tab(page, "Favorites").click();
  await expect(page.getByPlaceholder("Search meals or ingredients")).toBeVisible();
  await tab(page, "Week").click();
  await expect(page.getByTestId("tonight-name")).toHaveText(HYPHENS);
  expect(await page.evaluate(() => window.__turns)).toBe(0);
});

test("the line for a slow screen leaves when the screen comes, and is not there on the way back", async ({ page }) => {
  await createHousehold(page);
  await page.waitForLoadState("networkidle");
  // Household could not be fetched ahead of the tap, and takes 800 ms to come after it: the line draws after 300.
  let tapped = false;
  await page.route(/\/household(\?|$)/, async (route) => {
    if (!tapped) return route.abort();
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.goto("/week");
  await page.waitForLoadState("networkidle");
  const line = page.locator(".bk-waiting");
  const tab = (name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
  tapped = true;
  await tab("Household").click();
  await expect(line).toBeVisible();
  await expect(page).toHaveURL(/\/household$/);
  await expect(line).toHaveCount(0);
  await tab("Week").click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.locator(".bk-turn")).toHaveCount(0);
  await expect(line).toHaveCount(0);
});
