import { expect, test, type Locator, type Page } from "@playwright/test";
import { openHousehold } from "./helpers/open-household";
import { routeFoodImages } from "./helpers/fixtures";
import { chooseStore, listTotal, openList } from "./helpers/flows-b";
import { dollarsToCents } from "./helpers/fred-meyer";
import { createHousehold } from "./helpers/household";

// Runs against the Kroger fixtures (KROGER_FAKE=1): baby spinach and rolled oats each have a cheaper
// conventional product and a dearer organic one.
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
});

const row = (page: Page, name: string): Locator => page.getByTestId("list-row").filter({ hasText: name });

async function addStaple(page: Page, name: string, unit: string, type: string): Promise<void> {
  const staples = page.getByRole("region", { name: "Staples" });
  await staples.getByRole("button", { name: "+ Add staple" }).click();
  await staples.getByLabel("Name").fill(name);
  await staples.getByLabel("Amount").fill("1");
  await staples.getByLabel("Unit").fill(unit);
  await staples.getByLabel("Type").selectOption({ label: type });
  await staples.getByRole("button", { name: "Save staple" }).click();
  await expect(staples.getByTestId("staple-row").filter({ hasText: name })).toBeVisible();
}

async function setOrganic(page: Page, on: boolean): Promise<void> {
  await openHousehold(page);
  const organic = page.getByRole("region", { name: "Where things come from" }).getByRole("switch", { name: "Prefer organic" });
  await expect(organic).toBeChecked({ checked: !on });
  const saved = page.waitForResponse((r) => r.url().includes("/rest/v1/households") && r.request().method() === "PATCH");
  await organic.setChecked(on);
  expect((await saved).ok()).toBe(true);
}

test("Prefer organic: produce goes organic and the total follows; pantry stays; off goes back", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  await createHousehold(page, "prefer-organic");
  await chooseStore(page);
  await addStaple(page, "Baby spinach", "bag", "Produce");
  await addStaple(page, "Rolled oats", "box", "Pantry");

  // Off: the cheapest product, no tag.
  await openList(page);
  const spinach = row(page, "Baby spinach");
  const oats = row(page, "Rolled oats");
  await expect(spinach.getByText("Kroger Baby Spinach")).toBeVisible();
  await expect(spinach.getByTestId("row-total")).toHaveText("$2.49");
  await expect(oats.getByText("Kroger Old Fashioned Rolled Oats")).toBeVisible();
  await expect(page.getByTestId("organic-tag")).toHaveCount(0);
  await expect.poll(async () => dollarsToCents(await listTotal(page).textContent())).toBeGreaterThan(0);
  const before = dollarsToCents(await listTotal(page).textContent());

  // On: the organic spinach, tagged, and the total is $1.50 more; the oats are left alone.
  await setOrganic(page, true);
  await openList(page);
  await expect(spinach.getByText("Simple Truth Organic Baby Spinach")).toBeVisible();
  await expect(spinach.getByTestId("organic-tag")).toHaveText("Organic");
  await expect(spinach.getByTestId("row-total")).toHaveText("$3.99");
  await expect(oats.getByText("Kroger Old Fashioned Rolled Oats")).toBeVisible();
  await expect(oats.getByTestId("organic-tag")).toHaveCount(0);
  await expect.poll(async () => dollarsToCents(await listTotal(page).textContent())).toBe(before + 150);
  await spinach.screenshot({ path: `${shots}/prefer-organic-row.png` });

  // The cart review shows the same pick with its tag.
  await page.getByRole("link", { name: "Review and send to Fred Meyer" }).click();
  await expect(page.getByRole("heading", { name: "Review your Fred Meyer cart" })).toBeVisible();
  const line = page.getByTestId("review-line").filter({ hasText: "Simple Truth Organic Baby Spinach" });
  await expect(line.getByTestId("organic-tag")).toHaveText("Organic");
  await expect(page.getByTestId("review-line").filter({ hasText: "Kroger Old Fashioned Rolled Oats" }).getByTestId("organic-tag")).toHaveCount(0);

  // Off again: back to the cheaper product and the old total.
  await setOrganic(page, false);
  await openList(page);
  await expect(spinach.getByText("Kroger Baby Spinach")).toBeVisible();
  await expect(spinach.getByTestId("row-total")).toHaveText("$2.49");
  await expect(page.getByTestId("organic-tag")).toHaveCount(0);
  await expect.poll(async () => dollarsToCents(await listTotal(page).textContent())).toBe(before);
});
