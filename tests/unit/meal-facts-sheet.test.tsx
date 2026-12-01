// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MealFactsSheet, type FactsPatch } from "@/components/MealFactsSheet";
import type { MealFacts } from "@/lib/domain/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // jsdom has no layout and, depending on its version, no modal dialog.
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

const none: MealFacts = { steps: null, totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null };

describe("MealFactsSheet saves only what was changed", () => {
  it("minutes typed while a backfill wrote the method: the save carries the minutes alone", async () => {
    const saved: Partial<FactsPatch>[] = [];
    act(() =>
      root.render(
        <MealFactsSheet mealName="Soup" facts={none} source={null} onSave={async (p) => void saved.push(p)} onClose={() => {}} />,
      ),
    );
    // The backfill lands while the sheet is open: the meal (and so the facts passed in) now has a method.
    act(() =>
      root.render(
        <MealFactsSheet
          mealName="Soup"
          facts={{ ...none, method: "stovetop", steps: ["Simmer."] }}
          source={null}
          onSave={async (p) => void saved.push(p)}
          onClose={() => {}}
        />,
      ),
    );
    const input = document.querySelector<HTMLInputElement>("#facts-minutes")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      set?.call(input, "25");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = input.closest("form")!;
    await act(async () => {
      form.requestSubmit();
    });
    expect(saved).toEqual([{ totalMinutes: 25 }]);
  });
});
