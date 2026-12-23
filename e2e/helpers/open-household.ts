import { expect, type Page } from "@playwright/test";

/** Opens the lines on the Household page that fold away (Dinner time, Stores, Reminders and so on). */
export async function unfold(page: Page): Promise<void> {
  const lines = page.locator('main h3 > button[aria-expanded="false"]');
  await expect(page.locator("main h3 > button[aria-expanded]").first()).toBeVisible();
  // Each tap takes one out of the list.
  for (let left = await lines.count(); left > 0; left -= 1) await lines.first().click();
  await expect(lines).toHaveCount(0);
}

/** Goes to the Household page with everything on it unfolded. */
export async function openHousehold(page: Page): Promise<void> {
  await page.goto("/household");
  await unfold(page);
}
