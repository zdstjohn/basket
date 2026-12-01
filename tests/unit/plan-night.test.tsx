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
  kind: "draft", day: "wed", busy: false, name: "Chicken sausage jambalaya", photo: null, reason: "A regular · Everyone liked it",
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
