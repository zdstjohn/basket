import { expect, test } from "@playwright/test";
import { openHousehold } from "../helpers/open-household";
import { createHousehold } from "../helpers/household";
import { routeFoodImages } from "../helpers/fixtures";
import { planTacos } from "../helpers/fred-meyer";

// This server has no Instacart key. The app is today's app: the word Safeway is nowhere and nothing errors.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
});

test("no Instacart key: Safeway is nowhere, in the screens or the server HTML", async ({ page }) => {
  await createHousehold(page, "nokey");
  await planTacos(page);

  for (const path of ["/list", "/list?store=safeway", "/household", "/week", "/week/plan"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/Safeway|Instacart/)).toHaveCount(0);
    const html = await (await page.request.get(path)).text();
    expect(html, `server HTML of ${path}`).not.toMatch(/Safeway|Instacart/);
  }

  await page.goto("/list?store=safeway&ic=busy");
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByTestId("instacart-answer")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Shop on Instacart" })).toHaveCount(0);

  // The Household "Where things come from" sheet offers three stores only.
  await openHousehold(page);
  await page.getByRole("region", { name: "Stores", exact: true }).getByRole("button", { name: /^Produce/ }).click();
  await expect(page.getByRole("dialog", { name: "Produce" }).getByRole("radio")).toHaveCount(3);
  await page.goto("/list");
  await page.getByTestId("list-row").first().getByRole("button").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to another store" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Costco", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: /Safeway/ })).toHaveCount(0);
});

test("no Instacart key: the route answers not available", async ({ page }) => {
  await createHousehold(page, "nokeyroute");
  const res = await page.request.post("/api/instacart/list", {
    headers: { origin: "http://localhost:3200" },
    form: { items: JSON.stringify([{ canonical: "onion", text: "1", qty: { amount: 1, kind: "count", base: "each" } }]) },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(404);
  expect(await res.text()).toBe("");
});
