// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updateHousehold = vi.fn();
const offline = { value: false };

vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/db/queries/household", () => ({ updateHousehold: (...a: unknown[]) => updateHousehold(...a) }));
vi.mock("@/components/verdicts/useDinnerToAsk", () => ({ useOffline: () => offline.value }));
// The reminders section pulls in push and prefs code this row never uses.
vi.mock("@/components/household/RemindersSection", async () => {
  const { clockMinutes, clockWords } = await import("@/lib/domain/prep");
  return {
    quarters: (from: string, to: string, also?: string) => {
      const out: string[] = [];
      for (let m = clockMinutes(from); m <= clockMinutes(to); m += 15) {
        out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
      }
      if (also && !out.includes(also)) out.push(also);
      return out.map((value) => ({ value, label: clockWords(value) }));
    },
  };
});

import { DinnerTimeRow } from "@/components/household/DinnerTimeRow";
import type { Household } from "@/lib/db/rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const household = { id: "h1", dinner_time: "18:00:00" } as unknown as Household;
let host: HTMLDivElement;
let root: Root;
const select = () => host.querySelector('select[aria-label="Dinner is usually at"], select') as HTMLSelectElement;
async function pick(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.value = false;
  updateHousehold.mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("dinner time row", () => {
  it("is there and settable with reminders off: no push, prefs or reminders section involved", async () => {
    await act(async () => root.render(<DinnerTimeRow household={household} />));
    expect(host.textContent).toContain("Dinner is usually at");
    expect(host.textContent).toContain("For everyone in the household");
    expect(select().value).toBe("18:00");
    expect(select().disabled).toBe(false);
    await pick(select(), "17:30");
    expect(updateHousehold).toHaveBeenCalledWith(expect.anything(), "h1", { dinner_time: "17:30" });
    expect(select().value).toBe("17:30");
  });
  it("offers quarter hours from 4 pm to 9 pm", async () => {
    await act(async () => root.render(<DinnerTimeRow household={household} />));
    expect(select().options.length).toBe(21);
  });
  it("puts the old time back and says so when the save fails", async () => {
    updateHousehold.mockRejectedValue(new Error("x"));
    await act(async () => root.render(<DinnerTimeRow household={household} />));
    await pick(select(), "19:00");
    expect(select().value).toBe("18:00");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("That didn’t save. Try again.");
  });
  it("is locked while offline", async () => {
    offline.value = true;
    await act(async () => root.render(<DinnerTimeRow household={household} />));
    expect(select().disabled).toBe(true);
  });
});
