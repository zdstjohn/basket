// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import { familyOfFive } from "@/lib/fixtures/household";

vi.mock("@/lib/db/queries/meals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/meals")>()),
  updateMeal: vi.fn(),
}));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: vi.fn(async () => []), saveVerdict: vi.fn() }));

import { MealSheet } from "@/components/MealSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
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

// 12 tortillas and 1 onion for 4, scaled to a family of five: the scaled counts are not whole.
const mealRow = {
  id: "m1", household_id: "h1", name: "Tacos", base_servings: 4,
  ingredients: [
    { canonical: "corn tortillas", amount: 9.12, unit: "each", role: "bakery" },
    { canonical: "yellow onion", amount: 0.72, unit: "each", role: "produce" },
    { canonical: "rice", amount: 1.3, unit: "lb", role: "pantry" },
  ],
  veg_swap: null, everyone_vegetarian: true, is_favorite: true, is_regular: false, created_at: "", photo_credit: null,
  photo_credit_url: null, photo_path: null, photo_url: null, photo_preview: null, photo_width: null,
  source_url: null, times_planned: 1, person_changes: [], steps: null, total_minutes: null,
  method: null, make_ahead: false, rating: null, rating_count: null, likes: null, facts_checked_at: null,
} as unknown as MealRow;
const weekMeal = { week_id: "w1", day: "fri", slot: "dinner", meal_id: "m1", servings_override: 5 } as unknown as WeekMeal;

describe("MealSheet ingredients", () => {
  it("shows countable items as whole numbers and keeps the decimals on weights", async () => {
    await act(async () => {
      root.render(
        <MealSheet sb={{} as never} householdId="h1" meal={mealRow} weekMeal={weekMeal} day="fri" photo={null}
          people={familyOfFive} nights={[weekMeal]} mealNames={{}} weekDays={["sun", "mon", "tue", "wed", "thu", "fri", "sat"]}
          busyDays={[]} dinnerTime="6:00 pm" onClose={() => {}} onChanged={async () => {}} />,
      );
    });
    const rows = [...document.querySelectorAll('section[aria-label="Ingredients"] li')].map((li) => li.textContent ?? "");
    const tortillas = rows.find((r) => r.includes("corn tortillas"));
    const onion = rows.find((r) => r.includes("yellow onion"));
    const rice = rows.find((r) => r.includes("rice"));
    expect(tortillas).toMatch(/corn tortillas\s*\d+(?!\.|\d)/);
    expect(tortillas).not.toMatch(/\d\.\d/);
    expect(onion).not.toMatch(/\d\.\d|0/);
    expect(rice).toMatch(/lb/);
  });
});
