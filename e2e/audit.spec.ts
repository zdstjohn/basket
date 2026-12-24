import { expect, test } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { seedFavorites } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { soup } from "../lib/fixtures/soup";

// Found by the Dec 21 audit.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

test("the site lets its own pages use the microphone, so speech-to-text can start", async ({ page }) => {
  const res = await page.goto("/login");
  expect(res!.headers()["permissions-policy"]).toContain("microphone=(self)");
  expect(res!.headers()["x-powered-by"]).toBeUndefined();
  const allowed = await page.evaluate(() => {
    const d = document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } };
    return d.featurePolicy ? d.featurePolicy.allowsFeature("microphone") : null; // null: this browser can't say
  });
  expect(allowed).not.toBe(false);
});

test("on a Friday, a favorite goes on Friday, not on the empty Sunday that has passed", async ({ page }) => {
  const email = await createHousehold(page, "audit-friday");
  await seedFavorites(email, [{ meal: { ...soup, name: "Lentil soup" } }]);
  await pinToday(page, "fri");
  await page.goto("/favorites");
  await page.getByRole("button", { name: "Add Lentil soup to this week" }).click();
  await expect(page.getByText("Added Lentil soup to Friday.")).toBeVisible();
  await page.getByRole("button", { name: "Add Lentil soup to this week" }).click();
  await expect(page.getByText("Added Lentil soup to Saturday.")).toBeVisible();
  await page.getByRole("button", { name: "Add Lentil soup to this week" }).click();
  // This week is full, so it goes on next week's first night instead.
  await expect(page.getByText("This week is full, so Lentil soup is on next Sunday.")).toBeVisible();
});

test("an address that doesn't exist leads back to this week", async ({ page }) => {
  await createHousehold(page, "audit-404");
  const res = await page.goto("/nowhere");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "That page isn’t here" })).toBeVisible();
  await page.getByRole("link", { name: "Go to this week" }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
});
