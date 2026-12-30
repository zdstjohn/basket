import { expect, type Page } from "@playwright/test";
import { answerPlan, nextButton, onQuestion, planButton } from "../helpers/plan";
import { FOOD_JPG } from "../helpers/fixtures";
import type { Screen } from "./shared";

/** A question with its week read in: until then it is a skeleton with its button off. */
async function questionReady(page: Page, question: keyof typeof onQuestion) {
  await expect(onQuestion[question](page)).toBeVisible();
  await expect(question === "week" ? planButton(page) : nextButton(page)).toBeEnabled({ timeout: 15_000 });
}

/** Screens a later phase adds that neither stream owns. */
export const SCREENS_LATER: Screen[] = [
  { name: "plan-likes", path: "/week/plan?step=likes", setup: (page) => questionReady(page, "likes") },
  { name: "plan-foods", path: "/week/plan?step=foods", setup: (page) => questionReady(page, "foods") },
  { name: "plan-nights", path: "/week/plan?step=nights", setup: (page) => questionReady(page, "nights") },
  { name: "plan-kids", path: "/week/plan?step=kids", setup: (page) => questionReady(page, "kids") },
  { name: "plan-kind", path: "/week/plan?step=week", setup: (page) => questionReady(page, "week") },
  {
    name: "plan-week",
    path: "/week/plan",
    setup: async (page) => {
      await answerPlan(page);
      await expect(page.locator('[data-testid^="plan-night-"]').first()).toBeVisible();
    },
  },
  { name: "use-it-up", path: "/week/use-up", setup: (page) => expect(page.getByRole("heading", { name: "Use it up" })).toBeVisible() },
  { name: "sales", path: "/week/sales", setup: (page) => expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible() },
  { name: "photograph", path: "/favorites/photograph", setup: (page) => expect(page.getByRole("button", { name: "Take a photo" })).toBeVisible() },
  {
    // A card as it was read, with a line to pick and a line to type.
    name: "check-card",
    path: "/favorites/photograph",
    setup: async (page) => {
      await page.getByTestId("card-photos").setInputFiles(FOOD_JPG);
      await page.getByRole("button", { name: "Read the recipe" }).click();
      await expect(page.getByRole("heading", { name: "2 lines to check" })).toBeVisible();
    },
  },
];
