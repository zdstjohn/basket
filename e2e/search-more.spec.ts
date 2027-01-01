import { expect, test, type Route } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { fakeSiteOptions } from "../lib/recipes/search/fake";
import { pinToday } from "./helpers/clock";

// "Show more recipes": the search shows up to 12 cards and asks for the next page of the web's results on a tap.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun"); // every night is still ahead
});

const base = fakeSiteOptions("tacos")[0];
const cards = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...base, url: `${base.url}-${from + i}`, title: `Curry number ${from + i}` }));

test("Show more adds the next page of recipes, then goes when there are no more", async ({ page }) => {
  const asked: unknown[] = [];
  await page.route("**/api/recipes/search", async (route: Route) => {
    const body = route.request().postDataJSON() as { page?: number };
    asked.push(body.page ?? 0);
    const first = (body.page ?? 0) === 0;
    await route.fulfill({
      json: { options: first ? cards(1, 12) : cards(13, 3), more: first },
    });
  });
  await createHousehold(page, "search-more");
  await page.goto("/week/add?day=thu&slot=dinner");
  await page.getByLabel(/What.s for dinner\?/).fill("curry");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("button", { name: /^Curry number \d+/ })).toHaveCount(12);
  await page.getByRole("button", { name: "Show more recipes" }).click();
  await expect(page.getByRole("button", { name: /^Curry number \d+/ })).toHaveCount(15);
  await expect(page.getByRole("button", { name: "Show more recipes" })).toHaveCount(0);
  expect(asked).toEqual([0, 1]);
});
