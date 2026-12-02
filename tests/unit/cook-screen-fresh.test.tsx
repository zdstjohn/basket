// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CookSnapshot } from "@/lib/cook/store";
import type { Person } from "@/lib/domain/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The network read is held open by the test, so it lands when the test says.
const net = vi.hoisted(() => ({ resolve: null as ((s: unknown) => void) | null }));
vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/cook/load", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/cook/load")>();
  return { ...real, fetchCookSnapshot: () => new Promise((r) => (net.resolve = r)) };
});

const M = "3f2a1c9e-1111-4222-8333-444455556666";
const household = { id: "house-1", time_zone: "America/Los_Angeles" };
const mom: Person = { id: "mom", name: "Mom", age: 39, diet: "vegetarian", appetite: 1, dislikes: [], allergies: [] };
const son: Person = { id: "son", name: "Son", age: 8, diet: "none", appetite: 1, dislikes: [], allergies: [] };

const snap = (people: Person[], steps: string[]): CookSnapshot => ({
  v: 1,
  mealId: M,
  meal: {
    id: M,
    name: "Peanut noodles",
    baseServings: 2,
    ingredients: [
      { canonical: "rice noodles", amount: 8, unit: "oz", role: "pantry" },
      { canonical: "peanuts", amount: 0.5, unit: "cup", role: "pantry" },
    ],
    vegSwap: null,
    everyoneVegetarian: true,
    isFavorite: false,
  },
  steps,
  totalMinutes: null,
  sourceUrl: null,
  sourceName: null,
  people,
  servingsOverride: null,
  needsFacts: false,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  net.resolve = null;
  window.history.replaceState(null, "", `/cook?meal=${M}`);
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
});

const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name);

describe("Cook mode mid-cook, when the fresh read lands", () => {
  it("shows a newly added allergy and keeps the steps and the place", async () => {
    const { saveCook, savePlace } = await import("@/lib/cook/store");
    const { todayIn } = await import("@/lib/domain/weeks");
    const { CookScreen } = await import("@/components/cook/CookScreen");
    const oldSteps = ["Boil the noodles.", "Toss with the peanuts.", "Serve."];
    expect(saveCook(snap([mom, son], oldSteps))).toBe(true);
    savePlace(M, 1, todayIn(household.time_zone));

    await act(async () => root.render(<CookScreen household={household} />));
    expect(host.textContent).toContain("Step 2 of 3");
    expect(host.querySelector('[data-testid="cook-step"]')?.textContent).toBe("Toss with the peanuts.");

    // The other phone gave Son a peanut allergy, and reworded the steps.
    const allergic = { ...son, allergies: ["peanuts"] };
    expect(net.resolve).not.toBeNull();
    await act(async () => net.resolve!(snap([mom, allergic], ["Cook the noodles.", "Add peanuts.", "Plate.", "Eat."])));

    act(() => button("Ingredients")!.click());
    const box = host.querySelector('[data-testid="allergy-box"]');
    expect(box?.textContent).toContain("peanuts");
    expect(box?.textContent).toContain("Son");
    // The steps and the place stay put: no jump mid-cook.
    expect(host.textContent).toContain("Step 2 of 3");
    expect(host.querySelector('[data-testid="cook-step"]')?.textContent).toBe("Toss with the peanuts.");
  });
});
