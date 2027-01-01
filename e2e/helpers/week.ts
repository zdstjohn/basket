import { expect, type Locator, type Page } from "@playwright/test";

/** A night on the Week screen: its row, or the big dinner at the top when it is the one leading (tonight, or next week's first). */
export const nightOf = (page: Page, day: string): Locator => page.locator(`[data-testid="day-row-${day}"], [data-testid="tonight"][data-night="${day}"]`);

/** Opens "Earlier this week", where the nights that have passed wait. */
export async function openEarlier(page: Page): Promise<void> {
  const fold = page.getByTestId("earlier");
  await expect(fold).toBeVisible();
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
}
