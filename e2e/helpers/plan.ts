import { expect, type Page } from "@playwright/test";

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
export const onQuestion = {
  likes: (page: Page) => heading(page, "What do you like?"),
  foods: (page: Page) => heading(page, "What do you have?"),
  nights: (page: Page) => heading(page, "Which nights are you cooking?"),
  week: (page: Page) => heading(page, "What kind of week?"),
};
/** "All 7" goes by the nights cooked. */
export type CountLabel = "None" | "1" | "2" | "3" | `All ${number}`;
export const nextButton = (page: Page) => page.getByRole("button", { name: "Next", exact: true });
export const planButton = (page: Page) => page.getByRole("button", { name: "Plan my week", exact: true });
export const countRadio = (page: Page, label: CountLabel) =>
  page.getByRole("radiogroup", { name: "How many new recipes?" }).getByRole("radio", { name: label, exact: true });

/**
 * On Plan my week: answers the four questions as they stand (with another count of new recipes, if given). A draft kept
 * from earlier today opens straight away, and then there is nothing to answer.
 */
export async function answerPlan(page: Page, o: { count?: CountLabel } = {}): Promise<void> {
  const plan = heading(page, "Your week");
  await expect(plan.or(nextButton(page))).toBeVisible({ timeout: 15_000 });
  await expect(async () => {
    expect((await plan.isVisible()) || (await nextButton(page).isEnabled())).toBe(true);
  }).toPass({ timeout: 15_000 });
  if (await plan.isVisible()) return;
  if (await onQuestion.likes(page).isVisible()) await nextButton(page).click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await nextButton(page).click();
  await expect(onQuestion.nights(page)).toBeVisible();
  await nextButton(page).click();
  await expect(onQuestion.week(page)).toBeVisible();
  if (o.count) await countRadio(page, o.count).click();
  await planButton(page).click();
  await expect(plan).toBeVisible();
}
