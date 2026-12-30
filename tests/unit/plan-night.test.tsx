// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PlanNight, type PlanNightProps } from "@/components/plan/PlanNight";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draft: Extract<PlanNightProps, { kind: "draft" }> = {
  kind: "draft", day: "wed", busy: false, name: "Chicken sausage jambalaya", photo: null, isNew: false, cuisine: null, reason: "A regular · Everyone liked it",
  note: "Mom: black beans instead", addsCents: 1900, pricing: false, exhausted: false, slot: "dinner", onTryAnother: () => {},
  onWhy: () => {},
};

describe("PlanNight: a drafted dinner", () => {
  it("M12: the card button reads its contents, the reason and the swap included, then Why this dinner", () => {
    act(() => root.render(<ul><PlanNight {...draft} /></ul>));
    const card = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(draft.name))!;
    expect(card.hasAttribute("aria-label")).toBe(false);
    const said = card.textContent ?? "";
    expect(said).toContain("A regular · Everyone liked it");
    expect(said).toContain("Mom: black beans instead");
    expect(said.trim().endsWith("Why this dinner")).toBe(true);
    expect(card.querySelector(".sr-only")?.textContent).toContain("Why this dinner");
  });
});

// Audit, Dec 21: an already-planned allergen dinner read only "Everyone vegetarian" here, though every other screen warned.
describe("PlanNight: a night already planned keeps its allergy line", () => {
  const kid = { id: "k", name: "Daughter", age: 4, diet: "none", appetite: 0.5, dislikes: [], allergies: ["peanuts"] } as never;
  const meal = { id: "m", name: "Satay noodles", baseServings: 4, everyoneVegetarian: true, ingredients: [], vegSwap: null } as never;
  it.each([
    ["fixed", { kind: "fixed", day: "fri", name: "Satay noodles", photo: null, note: "Already planned" }],
    ["leftovers", { kind: "leftovers", day: "sat", mealName: "Satay noodles", photo: null, note: "From Friday" }],
  ] as const)("%s", (_n, props) => {
    act(() => root.render(<ul><PlanNight {...props} meal={meal} people={[kid]} /></ul>));
    const flag = host.querySelector('[data-testid="result-flag"][data-kind="allergy"]');
    expect(flag?.textContent).toMatch(/peanut/i);
    act(() => root.render(<ul><PlanNight {...props} meal={meal} people={[]} /></ul>));
    expect(host.querySelector('[data-testid="result-flag"]')).toBeNull();
  });
});
