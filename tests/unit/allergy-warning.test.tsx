// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import type { Flag } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (el: ReactElement) => act(() => root.render(el));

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
});

const daughter: Person = { id: "p-d", name: "Daughter", age: 6, diet: "none", appetite: 0.6, dislikes: [], allergies: ["brie"] };
const flags: Flag[] = [{ kind: "allergy", food: "brie", found: ["brie"], often: false, people: [daughter] }];

describe("AllergyWarning", () => {
  it("is titled with the dinner, picks a different one first and adds anyway second", () => {
    const onPick = vi.fn();
    const onAnyway = vi.fn();
    render(<AllergyWarning name="Ratatouille with brie" flags={flags} people={[daughter]} anywayLabel="Add anyway" onPick={onPick} onAnyway={onAnyway} />);
    expect(host.querySelector("dialog")!.getAttribute("aria-label")).toBe("Allergy");
    expect(host.querySelector("h2")!.textContent).toBe("Ratatouille with brie");
    expect(host.textContent).toContain("brie");

    const buttons = [...host.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label") !== "Close");
    expect(buttons.map((b) => b.textContent)).toEqual(["Pick a different dinner", "Add anyway"]);
    expect(buttons[0].className).toContain("bg-accent");
    expect(buttons[1].className).not.toContain("bg-accent");

    act(() => buttons[0].click());
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onAnyway).not.toHaveBeenCalled();
    act(() => buttons[1].click());
    expect(onAnyway).toHaveBeenCalledTimes(1);
  });

  it("shows the label it is given", () => {
    render(<AllergyWarning name="Brie toast" flags={flags} people={[daughter]} anywayLabel="Add to this week anyway" onPick={() => {}} onAnyway={() => {}} />);
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toContain("Add to this week anyway");
  });

  it("never sounds like a guarantee", () => {
    render(<AllergyWarning name="Brie toast" flags={flags} people={[daughter]} anywayLabel="Add anyway" onPick={() => {}} onAnyway={() => {}} />);
    expect(host.textContent).not.toMatch(/\bsafe\b|free of/i);
  });
});
