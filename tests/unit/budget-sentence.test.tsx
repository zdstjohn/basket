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
    expect(l[0]).toContain("$50.00 of $200 so far. $150 left.");
    expect(l[1]).toBe("Includes 2 Safeway items at Basket’s estimate. Instacart’s prices and fees are its own.");
    expect(l[2]).toContain("Estimated total");
  });

  it("with no note nothing extra shows", () => {
    act(() => root.render(<BudgetSentence totalCents={5000} targetCents={20000} cushionCents={0} exact extraNote={null} />));
    expect(lines().join(" ")).not.toContain("Safeway");
    expect(lines()[0]).toContain("$50.00 of $200 so far. $150 left.");
  });

  it("with things not priced yet it says how many, not how much is left", () => {
    act(() => root.render(<BudgetSentence totalCents={5000} targetCents={20000} cushionCents={0} exact missing={3} />));
    expect(lines()[0]).toContain("so far, with 3 items not priced yet.");
    expect(lines()[0]).not.toContain("left");
  });

  it("over budget it still says so when things are not priced yet", () => {
    act(() => root.render(<BudgetSentence totalCents={25000} targetCents={20000} cushionCents={0} exact missing={1} />));
    expect(lines()[0]).toContain("with 1 item not priced yet.");
    expect(lines()[0]).toContain("$50");
  });
});
