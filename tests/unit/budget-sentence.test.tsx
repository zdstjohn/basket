// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetSentence } from "@/components/BudgetSentence";
import { safewayNote } from "@/lib/list/prices";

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

const lines = () => [...host.querySelectorAll("section p")].map((p) => p.textContent ?? "");

describe("BudgetSentence extraNote", () => {
  it("not exact, with the Safeway note: the lead is a guess and the note comes next", () => {
    act(() => root.render(<BudgetSentence totalCents={5000} targetCents={20000} cushionCents={0} exact={false} extraNote={safewayNote(2)} />));
    const l = lines();
    expect(l[0].startsWith("In the basket so far: ")).toBe(true);
    expect(l[1]).toBe("Includes 2 Safeway items at Basket’s estimate. Instacart’s prices and fees are its own.");
    expect(l[2]).toBe("$150 left.");
  });

  it("with no note nothing extra shows", () => {
    act(() => root.render(<BudgetSentence totalCents={5000} targetCents={20000} cushionCents={0} exact extraNote={null} />));
    expect(lines().join(" ")).not.toContain("Safeway");
    expect(lines()[0].startsWith("This week’s total: ")).toBe(true);
  });
});
