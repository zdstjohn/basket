// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import { familyOfFive } from "@/lib/fixtures/household";
import { soup } from "@/lib/fixtures/soup";

vi.mock("@/lib/db/queries/meals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/meals")>()),
  setPersonChanges: vi.fn(),
}));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: vi.fn(async () => []), saveVerdict: vi.fn() }));

import { MealSheet } from "@/components/MealSheet";
import { AllergySwapError, setPersonChanges } from "@/lib/db/queries/meals";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // jsdom has no modal dialog.
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const people: Person[] = familyOfFive.map((p) => (p.id === "daughter-4" ? { ...p, dislikes: ["mushrooms"] } : p));
const meal = {
  id: "m1", household_id: "h1", name: soup.name, base_servings: soup.baseServings, ingredients: soup.ingredients,
  veg_swap: null, everyone_vegetarian: false, is_favorite: true, created_at: "", photo_credit: null, photo_credit_url: null,
  photo_path: null, photo_url: null, photo_preview: null, photo_width: null, source_url: null, times_planned: 1,
  person_changes: [], steps: null, total_minutes: null, method: null, make_ahead: false, rating: null, rating_count: null,
  likes: null, facts_checked_at: null,
} as unknown as MealRow;
const weekMeal = { week_id: "w1", day: "fri", slot: "dinner", meal_id: "m1", servings_override: null } as unknown as WeekMeal;

async function leaveOut() {
  await act(async () => {
    root.render(
      <MealSheet sb={{} as never} householdId="h1" meal={meal} weekMeal={weekMeal} day="fri" photo={null} people={people}
        nights={[weekMeal]} mealNames={{}} weekDays={["sun", "mon", "tue", "wed", "thu", "fri", "sat"]} busyDays={[]} dinnerTime="18:00"
        onClose={() => {}} onChanged={async () => {}} />,
    );
  });
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Leave them out")!;
  await act(async () => button.click());
}
const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent?.trim());

describe("MealSheet: a change refused for an allergy", () => {
  it("says why, with no Try again", async () => {
    vi.mocked(setPersonChanges).mockRejectedValue(new AllergySwapError("walnuts", "Daughter (4)"));
    await leaveOut();
    expect(document.body.textContent).toContain("Walnuts is already swapped in for Daughter (4) and now matches an allergy. Change that first.");
    expect(buttons()).not.toContain("Try again");
  });
  it("any other failure keeps its own words and Try again", async () => {
    vi.mocked(setPersonChanges).mockRejectedValue(new Error("offline"));
    await leaveOut();
    expect(document.body.textContent).toContain("We couldn’t change that. Try again.");
    expect(buttons()).toContain("Try again");
  });
});
