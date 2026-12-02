import { expect, test } from "@playwright/test";
import { createHousehold } from "./helpers/household";

test("the tab bar draws only Lucide icons", async ({ page }) => {
  await createHousehold(page, "a11y-nav");
  const nav = page.locator('nav[aria-label="Main"]');
  await expect(nav.locator("svg.lucide")).toHaveCount(4);
  await expect(nav.locator("svg:not(.lucide)")).toHaveCount(0);
});

// Every tab says where you are in the browser's title and the screen reader's page name.
test("document.title differs between the four tabs", async ({ page }) => {
  await createHousehold(page, "a11y-title");
  const nav = page.getByRole("navigation", { name: "Main" });
  const titles: string[] = [];
  for (const [name, url] of [
    ["This week", /\/week$/],
    ["Favorites", /\/favorites$/],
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
  await createHousehold(page, "a11y-safeway");
  await page.goto("/list?store=safeway");
  const tablist = page.getByRole("tablist", { name: "Stores" });
  await expect(tablist.getByRole("tab")).toHaveCount(4);
  const safeway = tablist.getByRole("tab", { name: /^Safeway/ });
  await expect(safeway).toHaveAttribute("aria-selected", "true");
  await safeway.focus();
  await page.keyboard.press("Home");
  await expect(tablist.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(safeway).toHaveAttribute("aria-selected", "true");
  await expect(safeway).toBeFocused();
});
