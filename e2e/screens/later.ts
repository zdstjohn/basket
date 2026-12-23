import { expect } from "@playwright/test";
import type { Screen } from "./shared";

/** Screens a later phase adds that neither stream owns. */
export const SCREENS_LATER: Screen[] = [
  {
    name: "plan-week",
    path: "/week/plan",
    setup: (page) => expect(page.locator('[data-testid^="plan-night-"]').first().or(page.getByText("Nothing to plan from yet."))).toBeVisible(),
  },
  { name: "use-it-up", path: "/week/use-up", setup: (page) => expect(page.getByRole("heading", { name: "Use it up" })).toBeVisible() },
  { name: "sales", path: "/week/sales", setup: (page) => expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible() },
];
