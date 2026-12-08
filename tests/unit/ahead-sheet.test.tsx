// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealRow } from "@/lib/db/rows";
import type { PrepItem } from "@/lib/domain/prep";
import { tacosRow } from "./leftover-fixtures";

vi.mock("@/lib/db/queries/meals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/meals")>()),
  setMealPrep: vi.fn(async () => ({})),
}));

import { AheadLine } from "@/components/prep/AheadLine";
import { AheadSheet } from "@/components/prep/AheadSheet";
import { setMealPrep } from "@/lib/db/queries/meals";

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

const slow: PrepItem = { id: "slow", kind: "slow_cooker", text: "Start the slow cooker", when: "hours_before", hours: 8, on: true };
const sb = {} as never;

async function openSheet(items: PrepItem[], extra: { onChanged?: () => Promise<void>; onClose?: () => void } = {}) {
  await act(async () => {
    root.render(
      <AheadSheet
        sb={sb}
        mealId="m1"
        mealName="Slow cooker chili"
        items={items}
        dinnerTime="18:00"
        onChanged={extra.onChanged ?? (async () => {})}
        onClose={extra.onClose ?? (() => {})}
      />,
    );
  });
}

const text = () => document.body.textContent ?? "";
const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const textBoxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')];

async function typeInto(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AheadSheet", () => {
  it("says when a slow cooker has to start, with dinner at 6:00 pm", async () => {
    await openSheet([slow]);
    expect(text()).toContain("To do ahead");
    expect(text()).toContain("Slow cooker chili");
    expect(text()).toContain("With dinner at 6:00 pm, that’s by 10:00 am.");
    const hours = [...document.querySelectorAll("select")].find((s) => s.value === "8");
    expect(hours).toBeTruthy();
    expect([...hours!.options].slice(0, 4).map((o) => o.textContent)).toEqual(["½ hour", "1 hour", "1½ hours", "2 hours"]);
  });

  it("says Off when the reminder is switched off", async () => {
    await openSheet([slow]);
    const sw = document.querySelector<HTMLInputElement>('input[role="switch"]')!;
    expect(sw.getAttribute("aria-label")).toBe("Remind us: Start the slow cooker");
    await act(async () => sw.click());
    expect(text()).toContain("Off. With dinner at 6:00 pm, that would be by 10:00 am.");
  });

  it("says when there is nothing to do ahead", async () => {
    await openSheet([]);
    expect(text()).toContain("Nothing to do ahead for this one, as far as we can tell from the recipe.");
  });

  it("adds a row, focuses it, and keeps Save off until it has text", async () => {
    await openSheet([slow]);
    await act(async () => buttonNamed("+ Add something to do ahead")!.click());
    const boxes = textBoxes();
    expect(boxes).toHaveLength(2);
    expect(document.activeElement).toBe(boxes[1]);
    expect(buttonNamed("Save")!.disabled).toBe(true);
    await typeInto(boxes[1], "Chop the onions");
    expect(buttonNamed("Save")!.disabled).toBe(false);
  });

  it("hides Add at eight items", async () => {
    const eight = Array.from({ length: 8 }, (_, i): PrepItem => ({ ...slow, id: `i${i}`, kind: "other", when: "night_before", hours: null }));
    await openSheet(eight);
    expect(buttonNamed("+ Add something to do ahead")).toBeUndefined();
  });

  it("saves the edited list, then tells the sheet and closes", async () => {
    const onChanged = vi.fn(async () => {});
    const onClose = vi.fn();
    await openSheet([slow], { onChanged, onClose });
    await typeInto(textBoxes()[0], "Start the chili");
    await act(async () => buttonNamed("Save")!.click());
    expect(setMealPrep).toHaveBeenCalledWith(sb, "m1", [{ ...slow, text: "Start the chili" }]);
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("says so when the save fails, and stays open", async () => {
    vi.mocked(setMealPrep).mockRejectedValueOnce(new Error("nope"));
    const onClose = vi.fn();
    await openSheet([slow], { onClose });
    await act(async () => buttonNamed("Save")!.click());
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("That didn’t save. Try again.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("removes an item", async () => {
    await openSheet([slow]);
    await act(async () => (document.querySelector('button[aria-label="Remove: Start the slow cooker"]') as HTMLButtonElement).click());
    expect(textBoxes()).toHaveLength(0);
  });
});

describe("AheadLine", () => {
  const meal = (prep: unknown) => ({ ...tacosRow, prep }) as unknown as MealRow;
  const render = async (m: MealRow) =>
    act(async () => {
      root.render(<AheadLine sb={sb} meal={m} dinnerTime="18:00" onChanged={async () => {}} />);
    });

  it("shows nothing until the meal’s prep is worked out", async () => {
    await render(meal(null));
    expect(document.querySelector('[data-testid="meal-ahead"]')).toBeNull();
  });

  it("shows the line and Edit", async () => {
    await render(meal([slow]));
    const row = document.querySelector('[data-testid="meal-ahead"]')!;
    expect(row.textContent).toContain("Ahead: start the slow cooker by 10:00 am");
    expect(buttonNamed("Edit")).toBeTruthy();
  });

  it("says nothing found, with Add", async () => {
    await render(meal([]));
    expect(document.querySelector('[data-testid="meal-ahead"]')!.textContent).toContain("Ahead: nothing found");
    await act(async () => buttonNamed("Add")!.click());
    expect(text()).toContain("To do ahead");
  });

  it("says reminders are off, with Edit, when every item is switched off", async () => {
    await render(meal([{ ...slow, on: false }]));
    const row = document.querySelector('[data-testid="meal-ahead"]')!;
    expect(row.textContent).toContain("Ahead: reminders are off");
    expect(row.textContent).not.toContain("nothing found");
    expect(buttonNamed("Edit")).toBeTruthy();
    expect(buttonNamed("Add")).toBeFalsy();
  });
});
