import { expect, test, type Page } from "@playwright/test";
import { signInAs, uniqueEmail } from "./helpers/auth";
import { clientFor } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { addFromSearch } from "./helpers/flows-a";
import { addStaple, createHousehold, joinAsPartner, onboard } from "./helpers/household";
import { openHousehold } from "./helpers/open-household";
import type { Day } from "../lib/domain/weeks";

// What the simpler Basket added: your own things on the list, setup in three steps, and rating a dinner as you finish it.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
});

const row = (page: Page, name: string) => page.getByTestId("list-row").filter({ hasText: name });
const box = (page: Page) => page.getByLabel("Add something to your list");
const today = () => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(new Date()).toLowerCase() as Day;

test("your own things go on the list, on both phones, and come off again", async ({ page, browser }) => {
  const email = await createHousehold(page, "own-items");
  const { context, page: other } = await joinAsPartner(page, browser);
  await other.goto("/list");
  await expect(other.locator('[data-live="on"]')).toBeAttached();

  await page.goto("/list");
  await expect(page.locator('[data-live="on"]')).toBeAttached();
  await box(page).fill("milk");
  await box(page).press("Enter");
  await expect(row(page, "Milk")).toHaveCount(1);
  await expect(box(page)).toHaveValue("");
  await expect(page.getByText("Milk is on your list.")).toBeVisible();
  // Typed again it is still one row, and it says so.
  await box(page).fill("Milk");
  await box(page).press("Enter");
  await expect(page.getByText("Milk is already on your list.")).toBeVisible();
  await expect(row(page, "Milk")).toHaveCount(1);
  // Anything at all, not only food.
  await box(page).fill("birthday candles");
  await page.getByRole("button", { name: "Add “birthday candles”" }).click();
  await expect(row(page, "Birthday candles")).toHaveCount(1);

  await expect(row(other, "Milk")).toBeVisible({ timeout: 10_000 });
  await other.getByRole("checkbox", { name: "Got Milk" }).check();
  await expect(page.getByRole("checkbox", { name: "Got Milk" })).toBeChecked({ timeout: 10_000 });

  await page.reload();
  await row(page, "Birthday candles").getByRole("button", { name: /Birthday candles/ }).click();
  await page.getByRole("dialog", { name: "Birthday candles" }).getByRole("button", { name: "Take it off the list" }).click();
  await expect(row(page, "Birthday candles")).toHaveCount(0);
  const { data } = await (await clientFor(email)).from("week_added").select("canonical");
  expect(data).toEqual([{ canonical: "milk" }]);
  await context.close();
});

test("setup: who eats here, allergies, then the store, and Household has them all", async ({ page }) => {
  await signInAs(page, uniqueEmail("setup"));
  await onboard(page);
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await page.getByRole("button", { name: /^Add an allergy for Son/ }).click();
  await page.getByRole("button", { name: "Peanut", exact: false }).first().click();
  await page.getByRole("button", { name: /^Another allergy for Son/ }).click();
  await page.getByRole("textbox", { name: /^Another allergy for Son/ }).fill("kiwi");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Kiwi" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await page.getByLabel("ZIP code").fill("98402");
  await page.getByRole("button", { name: "Find stores" }).click();
  await expect(page.getByRole("button", { name: "Start planning" })).toBeDisabled();
  await page.locator("label", { hasText: "Tacoma-Stevens" }).click();
  await page.getByRole("button", { name: "Start planning" }).click();
  await expect(page).toHaveURL(/\/week$/);

  await openHousehold(page);
  await expect(page.getByTestId("person-row").filter({ hasText: "Son" })).toContainText(/peanut/i);
  await expect(page.getByTestId("person-row").filter({ hasText: "Son" })).toContainText(/kiwi/i);
  await expect(page.getByRole("region", { name: "Stores" }).getByText("Tacoma-Stevens", { exact: true })).toBeVisible();
});

test("done cooking asks how it was, once, and the answer is kept", async ({ page }) => {
  const email = await createHousehold(page, "rate-now");
  await addFromSearch(page, { day: today(), query: "tacos", pick: "Chicken tacos · Allrecipes" });
  await page.getByTestId("tonight").getByRole("link", { name: "Start cooking" }).click();
  await page.getByRole("button", { name: "Start with step 1" }).click();
  const next = page.getByRole("button", { name: "Next step" });
  const done = page.getByRole("button", { name: "Done cooking" });
  while (!(await done.isVisible())) await next.click();
  await done.click();

  const ask = page.getByTestId("after-dinner");
  await expect(ask).toContainText("Chicken tacos");
  await ask.getByRole("button", { name: "Everyone liked it" }).click();
  await expect(page).toHaveURL(/\/week$/);
  const { data } = await (await clientFor(email)).from("meal_verdicts").select("status, votes");
  expect(data).toHaveLength(1);
  expect(data![0].status).toBe("answered");
  expect(Object.values(data![0].votes as Record<string, string>)).toEqual(["up", "up", "up", "up", "up"]);
});

test("what you buy every week lives on Groceries, one tap from Household", async ({ page }) => {
  await createHousehold(page, "groceries");
  await page.goto("/household");
  await page.getByRole("link", { name: /^Groceries/ }).click();
  await expect(page).toHaveURL(/\/household\/groceries$/);
  await addStaple(page, "eggs", "Eggs");
  await page.goto("/list");
  await expect(row(page, "Eggs")).toBeVisible();
  await page.goto("/household/groceries");
  await page.getByRole("button", { name: "Remove Eggs" }).click();
  await expect(page.getByTestId("staple-row")).toHaveCount(0);
  await page.goto("/list");
  await expect(page.getByText("Your list is clear.")).toBeVisible();
});
