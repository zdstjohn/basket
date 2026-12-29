import { expect, type Page } from "@playwright/test";
import { answerPlan, nextButton, onQuestion, planButton } from "../helpers/plan";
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
];
