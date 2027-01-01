import type { Page } from "@playwright/test";

/** Add a recipe (on Recipes and on Add a dinner), then one of the ways in its sheet. */
export async function addBy(page: Page, way: "Find one online" | "Take a photo" | "Paste a link" | "Type it in" | "Match a dish"): Promise<void> {
  await page.getByRole("button", { name: "Add a recipe" }).click();
  await page.getByRole("dialog", { name: "Add a recipe" }).getByText(way, { exact: true }).click();
}
