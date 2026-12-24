// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/queries/plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/plan")>()),
  removeWeekMeals: vi.fn(),
}));

import { AddedLine } from "@/components/plan/AddedLine";
import { removeWeekMeals, UndoFailedError } from "@/lib/db/queries/plan";
import { ADDED_KEY, ADDED_MS, markAdded, type AddedNote } from "@/lib/plan/added";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  sessionStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const NOW = 1_800_000_000_000;
const note = (over: Partial<AddedNote> = {}): AddedNote => ({
  weekStart: "2026-12-20",
  added: [
    { id: "r1", day: "mon", mealId: "m1" },
    { id: "r2", day: "tue", mealId: "m2" },
    { id: "r3", day: "thu", mealId: "m3" },
  ],
  skipped: ["wed"],
  alreadyPlanned: [],
  dropped: [],
  at: NOW,
  ...over,
});

async function show(n: AddedNote, o: { onUndone?: (kept: string[]) => void; onChanged?: () => Promise<void> } = {}) {
  await act(async () => {
    root.render(
      <AddedLine sb={{} as never} note={n} onUndone={o.onUndone ?? (() => {})} onChanged={o.onChanged ?? (async () => {})} />,
    );
  });
}
const line = () => host.querySelector('[data-testid="plan-added"]');
const undo = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo");

describe("AddedLine", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(NOW + 1_000);
  });

  it("says what was added and what was left", async () => {
    await show(note());
    expect(line()?.textContent).toContain("Added 3 dinners.");
    expect(line()?.textContent).toContain("Wednesday already had one, so we left it.");
    expect(line()?.querySelector(".font-bold")?.textContent).toBe("Added 3 dinners.");
    expect(undo()).toBeDefined();
  });

  it("with nothing added it still says so, and offers no Undo", async () => {
    await show(note({ added: [], skipped: [], dropped: ["fri"] }));
    expect(line()?.textContent).toContain("Nothing was added.");
    expect(line()?.textContent).toContain("Friday was left open.");
    expect(undo()).toBeUndefined();
  });

  it("Undo removes the added rows, then reloads the week", async () => {
    const order: string[] = [];
    vi.mocked(removeWeekMeals).mockImplementation(async () => {
      order.push("remove");
      return { removed: ["mon", "tue", "thu"], kept: [], failed: [] };
    });
    const onChanged = vi.fn(async () => void order.push("reload"));
    markAdded(note(), "2026-12-20", undefined, NOW);
    await show(note(), { onChanged });
    await act(async () => undo()!.click());
    expect(removeWeekMeals).toHaveBeenCalledWith({}, note().added);
    expect(order).toEqual(["remove", "reload"]);
    expect(sessionStorage.getItem(ADDED_KEY)).toBeNull();
    expect(line()).toBeNull();
  });

  it("kept days reach onUndone", async () => {
    vi.mocked(removeWeekMeals).mockResolvedValue({ removed: ["mon", "thu"], kept: ["tue"], failed: [] });
    const onUndone = vi.fn();
    await show(note(), { onUndone });
    await act(async () => undo()!.click());
    expect(onUndone).toHaveBeenCalledWith(["tue"]);
  });

  it("a rejected removal keeps the line and says so", async () => {
    vi.mocked(removeWeekMeals).mockRejectedValue(new Error("offline"));
    await show(note());
    await act(async () => undo()!.click());
    expect(line()?.textContent).toContain("Added 3 dinners.");
    expect(line()?.textContent).toContain("We couldn’t undo that. Try again.");
    expect(undo()).toBeDefined();
  });

  it("an undo that failed part way says which, and a retry tries only the failed nights", async () => {
    vi.mocked(removeWeekMeals).mockRejectedValueOnce(
      new UndoFailedError("boom", { removed: ["mon", "tue"], kept: [], failed: ["thu"] }),
    );
    const onChanged = vi.fn(async () => {});
    await show(note(), { onChanged });
    await act(async () => undo()!.click());
    expect(line()?.textContent).toContain("Took out Monday and Tuesday. Thursday may still be planned.");
    expect(onChanged).toHaveBeenCalled();
    vi.mocked(removeWeekMeals).mockResolvedValueOnce({ removed: ["thu"], kept: [], failed: [] });
    await act(async () => undo()!.click());
    expect(vi.mocked(removeWeekMeals).mock.calls[1]![1]).toEqual([{ id: "r3", day: "thu", mealId: "m3" }]);
    expect(line()).toBeNull();
  });

  it("says an already-planned night in words, and never hands it to Undo", async () => {
    vi.mocked(removeWeekMeals).mockResolvedValue({ removed: ["mon"], kept: [], failed: [] });
    const n = note({ added: [{ id: "r1", day: "mon", mealId: "m1" }], skipped: [], alreadyPlanned: ["wed", "fri"] });
    await show(n);
    expect(line()?.textContent).toContain("Added 1 dinner.");
    expect(line()?.textContent).toContain("Wednesday and Friday already had these dinners, so we left them.");
    await act(async () => undo()!.click());
    expect(removeWeekMeals).toHaveBeenCalledTimes(1);
    expect(removeWeekMeals).toHaveBeenCalledWith({}, [{ id: "r1", day: "mon", mealId: "m1" }]);
  });

  it("M9: never expires while an Undo failure is shown", async () => {
    vi.mocked(removeWeekMeals).mockRejectedValueOnce(
      new UndoFailedError("boom", { removed: ["mon", "tue"], kept: [], failed: ["thu"] }),
    );
    await show(note());
    await act(async () => undo()!.click());
    expect(line()?.textContent).toContain("Took out Monday and Tuesday. Thursday may still be planned. Try Undo again.");
    await act(async () => vi.advanceTimersByTime(ADDED_MS * 2));
    expect(line()?.textContent).toContain("Thursday may still be planned. Try Undo again.");
    expect(undo()).toBeDefined();
  });

  it("M9: never expires while Undo is running", async () => {
    let finish: (v: { removed: ("mon" | "tue" | "thu")[]; kept: never[]; failed: never[] }) => void = () => {};
    vi.mocked(removeWeekMeals).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await show(note());
    await act(async () => undo()!.click());
    await act(async () => vi.advanceTimersByTime(ADDED_MS * 2));
    expect(line()).not.toBeNull();
    await act(async () => finish({ removed: ["mon", "tue", "thu"], kept: [], failed: [] }));
    expect(line()).toBeNull();
  });

  it("is gone 60 s after the note was made", async () => {
    await show(note());
    expect(line()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(ADDED_MS - 1_000 - 1));
    expect(line()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(1));
    expect(line()).toBeNull();
  });

  it("Undo is a real button of at least 44 px", async () => {
    await show(note());
    expect(undo()!.className).toContain("min-h-[46px]");
  });
});
