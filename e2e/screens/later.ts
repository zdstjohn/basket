import { expect } from "@playwright/test";
import type { Screen } from "./shared";

/** Screens a later phase adds that neither stream owns. */
export const SCREENS_LATER: Screen[] = [
  {
    name: "plan-week",
    path: "/week/plan",
    setup: (page) => expect(page.getByTestId("plan-night-sun").or(page.getByText("Nothing to plan from yet."))).toBeVisible(),
  },
];
