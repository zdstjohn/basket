// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import { familyOfFive } from "@/lib/fixtures/household";
import { soup } from "@/lib/fixtures/soup";

vi.mock("@/lib/db/queries/meals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/meals")>()),
  updateMeal: vi.fn(),
}));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: vi.fn(async () => []), saveVerdict: vi.fn() }));

import { MealSheet } from "@/components/MealSheet";
import { updateMeal } from "@/lib/db/queries/meals";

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

const mealOf = (isRegular: boolean) =>
  ({
    id: "m1", household_id: "h1", name: soup.name, base_servings: soup.baseServings, ingredients: soup.ingredients,
    veg_swap: null, everyone_vegetarian: false, is_favorite: true, is_regular: isRegular, created_at: "", photo_credit: null,
    photo_credit_url: null, photo_path: null, photo_url: null, photo_preview: null, photo_width: null,
    source_url: "https://example.com/soup", times_planned: 1, person_changes: [], steps: null, total_minutes: null,
    method: null, make_ahead: false, rating: null, rating_count: null, likes: null, facts_checked_at: null,
  }) as unknown as MealRow;
const weekMeal = { week_id: "w1", day: "fri", slot: "dinner", meal_id: "m1", servings_override: null } as unknown as WeekMeal;

async function open(isRegular: boolean) {
  await act(async () => {
    root.render(
      <MealSheet sb={{} as never} householdId="h1" meal={mealOf(isRegular)} weekMeal={weekMeal} day="fri" photo={null}
        people={familyOfFive} nights={[weekMeal]} mealNames={{}} weekDays={["sun", "mon", "tue", "wed", "thu", "fri", "sat"]}
        busyDays={[]} dinnerTime="18:00" onClose={() => {}} onChanged={async () => {}} />,
    );
  });
}
const toggle = () => document.querySelector<HTMLInputElement>('[data-testid="regular-row"] input[role="switch"]');

describe("MealSheet: A regular", () => {
  it("is a switch named A regular that shows the meal's flag", async () => {
    await open(true);
    expect(toggle()?.getAttribute("aria-label")).toBe("A regular");
    expect(toggle()?.checked).toBe(true);
    const note = document.getElementById(toggle()!.getAttribute("aria-describedby")!);
    expect(note?.textContent).toBe("Fine to plan every week.");
  });

  it("sits after Open the full recipe and before Ingredients", async () => {
    await open(false);
    const text = document.body.textContent ?? "";
    const link = text.indexOf("Open the full recipe");
    const row = text.indexOf("A regular");
    const ingredients = text.indexOf("Ingredients");
    expect(link).toBeGreaterThan(-1);
    expect(row).toBeGreaterThan(link);
    expect(ingredients).toBeGreaterThan(row);
  });

  it("a tap saves it", async () => {
    vi.mocked(updateMeal).mockResolvedValue(mealOf(true));
    await open(false);
    expect(toggle()?.checked).toBe(false);
    await act(async () => toggle()!.click());
    expect(updateMeal).toHaveBeenCalledWith({}, "m1", { is_regular: true });
    expect(toggle()?.checked).toBe(true);
  });

  it("M10: a second tap while the first is saving does nothing", async () => {
    let finish: (row: MealRow) => void = () => {};
    vi.mocked(updateMeal).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await open(false);
    await act(async () => toggle()!.click());
    await act(async () => toggle()!.click());
    expect(updateMeal).toHaveBeenCalledTimes(1);
    expect(updateMeal).toHaveBeenCalledWith({}, "m1", { is_regular: true });
    expect(toggle()?.checked).toBe(true);
    await act(async () => finish(mealOf(true)));
    expect(toggle()?.checked).toBe(true);
  });

  it("a failed save snaps it back and says so", async () => {
    vi.mocked(updateMeal).mockRejectedValue(new Error("offline"));
    await open(false);
    await act(async () => toggle()!.click());
    expect(toggle()?.checked).toBe(false);
    expect(document.body.textContent).toContain("That didn’t save. Try again.");
  });
});
