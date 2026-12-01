// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhySheet } from "@/components/plan/WhySheet";
import type { PlanMeal } from "@/components/plan/usePlanDraft";
import type { Night } from "@/lib/domain/plan";
import type { WordsCtx } from "@/lib/domain/plan-words";
import type { Meal, Person } from "@/lib/domain/types";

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
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const mom: Person = { id: "p1", name: "Mom", age: 38, diet: "vegetarian", appetite: 1, dislikes: [] };
const dad: Person = { id: "p2", name: "Dad", age: 40, diet: "none", appetite: 1, dislikes: [] };

const meal: Meal = {
  id: "m1",
  name: "Chicken sausage jambalaya",
  baseServings: 4,
  ingredients: [
    { canonical: "chicken sausage", amount: 1, unit: "lb", role: "meat" },
    { canonical: "rice", amount: 1, unit: "cup", role: "pantry" },
  ],
  vegSwap: { canonical: "kidney beans", amountPerServing: 0.5, unit: "cup", role: "veg_protein" },
  everyoneVegetarian: false,
  isFavorite: true,
  personChanges: [],
};

const pm = (o: Partial<PlanMeal> = {}): PlanMeal => ({
  meal,
  row: null,
  option: null,
  photo: null,
  facts: { steps: null, totalMinutes: 45, method: "stovetop", makeAhead: false, rating: null, ratingCount: null, likes: null },
  sourceUrl: "https://cook.example.com/jambalaya",
  site: "Example",
  ...o,
});

const ctx: WordsCtx = { day: "wed", people: [mom, dad], verdict: null, lastHad: null, minutes: 45, loved: null, drafted: 4, priciest: false };

const night = (points: Extract<Night, { kind: "draft" }>["points"]): Extract<Night, { kind: "draft" }> => ({
  day: "wed", kind: "draft", mealId: "m1", isNew: false, points, addsCents: 1900,
});

function render(p: { points?: Extract<Night, { kind: "draft" }>["points"]; meal?: PlanMeal; people?: Person[] } = {}) {
  const calls: string[] = [];
  act(() =>
    root.render(
      <WhySheet
        day="wed"
        night={night(p.points ?? [{ key: "regular", points: 10 }])}
        meal={p.meal ?? pm()}
        people={p.people ?? [mom, dad]}
        ctx={ctx}
        onTryAnother={() => calls.push("try")}
        onLeaveOpen={() => calls.push("leave")}
        onClose={() => calls.push("close")}
      />,
    ),
  );
  return calls;
}

const text = () => document.body.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;

describe("WhySheet", () => {
  it("names the day, the dinner, its facts and the reasons for it, with the swap box for Mom", () => {
    render();
    expect(document.querySelector("dialog")?.getAttribute("aria-label")).toBe("Why this dinner");
    expect(text()).toContain("Wednesday · draft");
    expect(text()).toContain("Chicken sausage jambalaya");
    expect(text()).toContain("45 min · Stovetop");
    expect(text()).toContain("For it");
    expect(text()).toContain("A regular in your house");
    expect(text()).toContain("Mom: kidney beans instead. It goes on the list too.");
  });

  it("an empty list hides its heading", () => {
    render();
    expect(text()).not.toContain("Against it");
    render({ points: [{ key: "over_budget", points: -5 }] });
    expect(text()).not.toContain("For it");
    expect(text()).toContain("Against it");
    expect(text()).toContain("Takes the week past your budget");
  });

  it("no swap box when nobody skips the meat, or there is no swap", () => {
    render({ people: [dad] });
    expect(text()).not.toContain("instead.");
    render({ meal: pm({ meal: { ...meal, vegSwap: null } }) });
    expect(text()).not.toContain("instead.");
  });

  it("M11: no swap box for someone whose own swap replaces the vegetarian swap", () => {
    const own: Meal = {
      ...meal,
      personChanges: [{ personId: "p1", food: "kidney beans", action: "swap", swap: { canonical: "tofu", amountPerServing: 0.25, unit: "lb", role: "veg_protein" } }],
    };
    render({ meal: pm({ meal: own }) });
    expect(text()).not.toContain("kidney beans instead.");
    const son: Person = { id: "p3", name: "Son", age: 8, diet: "vegetarian", appetite: 1, dislikes: [] };
    render({ meal: pm({ meal: own }), people: [mom, dad, son] });
    expect(text()).toContain("Son: kidney beans instead.");
    expect(text()).not.toContain("Mom and Son");
  });

  it("the full recipe opens in a new tab; no link without one", () => {
    render();
    const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.includes("Open the full recipe"))!;
    expect(a.getAttribute("href")).toBe("https://cook.example.com/jambalaya");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    render({ meal: pm({ sourceUrl: null }) });
    expect(text()).not.toContain("Open the full recipe");
  });

  it("Try another and Leave this night open close the sheet, then change the draft", async () => {
    const calls = render();
    await act(async () => {
      button("Try another").click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(calls).toEqual(["close", "try"]);

    act(() => root.unmount());
    root = createRoot(host);
    const again = render();
    await act(async () => {
      button("Leave this night open").click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(again).toEqual(["close", "leave"]);
  });

  it("says nothing about allergies", () => {
    render({ points: [{ key: "regular", points: 10 }, { key: "over_cushion", points: -5 }] });
    expect(text()).not.toMatch(/allerg|safe|nut-free|free of/i);
  });
});
