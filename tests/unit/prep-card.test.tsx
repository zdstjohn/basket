// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household } from "@/lib/db/rows";
import type { PrepDinner } from "@/lib/reminders/due";
import { at, chiliOn, tofuOn } from "./reminders-fixtures";

const listPrepDinners = vi.fn();
const markPrep = vi.fn();
const fillPrep = vi.fn(async () => 0);
vi.mock("@/lib/db/queries/reminders", () => ({
  listPrepDinners: (...a: unknown[]) => listPrepDinners(...a),
  markPrep: (...a: unknown[]) => markPrep(...a),
}));
vi.mock("@/lib/list/prep-client", () => ({ fillPrep: (...a: unknown[]) => fillPrep(...(a as [])) }));

import { PrepCard } from "@/components/prep/PrepCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const household = { id: "h1", time_zone: "America/Los_Angeles", dinner_time: "18:00:00" } as unknown as Household;

/** A client whose households read answers `dinnerTime` (a missing value when undefined). */
function client(dinnerTime?: string) {
  const builder: Record<string, unknown> = {};
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.single = async () => ({ data: dinnerTime === undefined ? {} : { dinner_time: dinnerTime }, error: null });
  return { from: () => builder } as never;
}

let host: HTMLDivElement;
let root: Root;
let online = true;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(at("11:00", "2026-11-25"));
  listPrepDinners.mockReset();
  markPrep.mockReset();
  fillPrep.mockClear();
  online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const three: PrepDinner[] = [chiliOn("2026-11-26"), tofuOn("2026-11-25")];

async function show(dinners: PrepDinner[], sb = client("18:00:00"), changes = 0) {
  listPrepDinners.mockResolvedValue({ dinners, unworked: [] });
  await act(async () => root.render(<PrepCard household={household} sb={sb} changes={changes} />));
}

const rowsText = () =>
  [...host.querySelectorAll("li")].map((li) => [...li.querySelectorAll("p")].map((p) => p.textContent));
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

describe("PrepCard", () => {
  it("shows the three rows in order, under To do ahead", async () => {
    await show(three);
    const section = host.querySelector('section[aria-label="To do ahead"]');
    expect(section).not.toBeNull();
    expect(section!.querySelector("h2")!.textContent).toBe("To do ahead");
    expect(rowsText()).toEqual([
      ["Today by 2:00 pm", "Marinate the tofu", "For tonight’s Crispy sesame tofu"],
      ["Tonight", "Soak the dried beans", "For Thursday’s Slow-cooker three-bean chili"],
      ["Tomorrow by 10:00 am", "Start the slow cooker", "For Thursday’s Slow-cooker three-bean chili"],
    ]);
    expect(listPrepDinners).toHaveBeenCalledWith(expect.anything(), "h1", ["2026-11-25", "2026-11-26"]);
    expect(host.innerHTML).not.toMatch(/accent/);
    // "Tomorrow by" is not soon, so it is the softer ink.
    const whens = [...host.querySelectorAll("li")].map((li) => li.querySelector("p")!.className);
    expect(whens[0]).toMatch(/text-ink(\s|$)/);
    expect(whens[2]).toMatch(/text-ink-soft/);
  });

  it("works out old meals once loaded", async () => {
    const old = { id: "m9", prep: null };
    listPrepDinners.mockResolvedValue({ dinners: three, unworked: [old] });
    await act(async () => root.render(<PrepCard household={household} sb={client("18:00")} changes={0} />));
    expect(fillPrep).toHaveBeenCalledWith(expect.anything(), [old]);
  });

  it("Done leaves a Done / Undo row for 6 seconds, then the row is gone", async () => {
    markPrep.mockResolvedValue(["soak"]);
    await show(three);
    await act(async () => button("Done: Soak the dried beans").click());
    expect(markPrep).toHaveBeenCalledWith(expect.anything(), "wm-chili", "soak", true);
    // Still in its place, now reading Done, with Undo.
    expect(rowsText()[1]).toEqual(["Done", "Soak the dried beans", "For Thursday’s Slow-cooker three-bean chili"]);
    expect(button("Undo: Soak the dried beans")).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(5900));
    expect(rowsText()).toHaveLength(3);
    await act(async () => vi.advanceTimersByTime(200));
    expect(rowsText().map((r) => r[1])).toEqual(["Marinate the tofu", "Start the slow cooker"]);
  });

  it("Undo brings the row back and marks it not done", async () => {
    markPrep.mockResolvedValueOnce(["soak"]).mockResolvedValueOnce([]);
    await show(three);
    await act(async () => button("Done: Soak the dried beans").click());
    await act(async () => button("Undo: Soak the dried beans").click());
    expect(markPrep).toHaveBeenLastCalledWith(expect.anything(), "wm-chili", "soak", false);
    expect(rowsText()[1]).toEqual(["Tonight", "Soak the dried beans", "For Thursday’s Slow-cooker three-bean chili"]);
    await act(async () => vi.advanceTimersByTime(7000));
    expect(rowsText()).toHaveLength(3);
  });

  it("a failed Undo keeps the step done instead of bringing it back", async () => {
    markPrep.mockResolvedValueOnce(["soak"]).mockRejectedValueOnce(new Error("down"));
    await show(three);
    await act(async () => button("Done: Soak the dried beans").click());
    await act(async () => button("Undo: Soak the dried beans").click());
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("That didn’t save. Try again.");
    expect(rowsText()[1][0]).toBe("Done");
    await act(async () => vi.advanceTimersByTime(7000));
    expect(rowsText().map((r) => r[1])).toEqual(["Marinate the tofu", "Start the slow cooker"]);
  });

  it("brings the row back with an alert when the save fails", async () => {
    markPrep.mockRejectedValue(new Error("down"));
    await show(three);
    await act(async () => button("Done: Soak the dried beans").click());
    expect(rowsText()[1][0]).toBe("Tonight");
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("That didn’t save. Try again.");
    await act(async () => vi.advanceTimersByTime(7000));
    expect(rowsText()).toHaveLength(3);
  });

  it("keeps a row marked done gone when a reload from before the write lands", async () => {
    let answer: (v: string[]) => void = () => {};
    markPrep.mockReturnValue(new Promise<string[]>((r) => (answer = r)));
    await show(three);
    await act(async () => button("Done: Soak the dried beans").click());
    // The week moved (another change) while the write is out: the load still has soak open.
    await act(async () => root.render(<PrepCard household={household} sb={client("18:00")} changes={1} />));
    await act(async () => answer(["soak"]));
    await act(async () => vi.advanceTimersByTime(6100));
    expect(rowsText().map((r) => r[1])).toEqual(["Marinate the tofu", "Start the slow cooker"]);
  });

  it("disables Done when offline, with the foot line", async () => {
    online = false;
    await show(three);
    expect(button("Done: Soak the dried beans").disabled).toBe(true);
    expect(host.textContent).toContain("You’re offline. Mark it done when you’re back.");
  });

  it("renders nothing when nothing is due", async () => {
    await show([]);
    expect(host.innerHTML).toBe("");
  });

  it("keeps the last rows when a load fails", async () => {
    await show(three);
    listPrepDinners.mockRejectedValue(new Error("down"));
    await act(async () => root.render(<PrepCard household={household} sb={client("18:00")} changes={1} />));
    expect(rowsText()).toHaveLength(3);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("drops today's rows once dinner has started, on the minute tick", async () => {
    vi.setSystemTime(at("17:58", "2026-11-25"));
    await show(three);
    expect(rowsText()).toHaveLength(3);
    await act(async () => vi.advanceTimersByTime(3 * 60_000));
    expect(rowsText().map((r) => r[1])).toEqual(["Soak the dried beans", "Start the slow cooker"]);
  });

  it.each([["18:00:00"], [undefined]])("reads dinner time %s as 6 pm (Tomorrow by 10:00 am)", async (dinnerTime) => {
    await show([chiliOn("2026-11-26")], client(dinnerTime));
    expect(rowsText()[1]).toEqual(["Tomorrow by 10:00 am", "Start the slow cooker", "For Thursday’s Slow-cooker three-bean chili"]);
  });
});
