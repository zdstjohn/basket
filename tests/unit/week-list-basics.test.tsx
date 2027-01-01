// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household, WeekMeal } from "@/lib/db/rows";
import type { Basic } from "@/lib/domain/basics";
import { familyOfFive } from "@/lib/fixtures/household";
import { tacosRow, wm } from "./leftover-fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const q = vi.hoisted(() => ({
  listBasics: vi.fn(),
  readDaysOff: vi.fn(),
  readSlots: vi.fn(),
  readWeekStart: vi.fn(),
  listWeekMeals: vi.fn(),
  listSides: vi.fn(),
  getMeals: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/components/StoreSetup", () => ({ useStoreSetup: () => ({ safeway: false }) }));
vi.mock("@/lib/realtime", () => ({ subscribeHousehold: () => () => {} }));
vi.mock("@/lib/list/estimates-client", async (orig) => ({ ...(await orig<object>()), requestEstimates: async () => [] }));
vi.mock("@/lib/list/matches-client", () => ({ requestMatches: async () => ({ matches: [], unreached: false }) }));
vi.mock("@/lib/db/queries/basics", () => ({ listBasics: q.listBasics, readDaysOff: q.readDaysOff, readSlots: q.readSlots }));
vi.mock("@/lib/db/queries/weeks", () => ({
  getOrCreateWeek: async () => ({ id: "w1" }),
  listWeekMeals: q.listWeekMeals,
  readWeekStart: q.readWeekStart,
}));
vi.mock("@/lib/db/queries/meals", async (orig) => ({ ...(await orig<object>()), getMeals: q.getMeals }));
vi.mock("@/lib/db/queries/household", () => ({ listPeople: async () => familyOfFive, getPreferOrganic: async () => null }));
vi.mock("@/lib/db/queries/kroger", () => ({ clearChoice: vi.fn(), listChoices: async () => [], listMatches: async () => [], setChoice: vi.fn() }));
vi.mock("@/lib/db/queries/sides", () => ({ listSides: q.listSides }));
vi.mock("@/lib/db/queries/use-up", () => ({ listUseUp: async () => [] }));
vi.mock("@/lib/db/queries/list", () => ({
  listAdded: async () => [],
  listAlwaysHave: async () => [],
  listItemState: async () => ({}),
  listItemStores: async () => [],
  listPrices: async () => [],
  listStaples: async () => [],
  setEstimate: vi.fn(),
  setItemState: vi.fn(),
  setItemStates: vi.fn(),
  setItemStore: vi.fn(),
}));

import { useWeekList } from "@/lib/useWeekList";

const household = { id: "h1", week_start: "mon", budget_cents: 20000, cushion_cents: 0, category_store: {}, kroger_location_id: null, prefer_organic: false } as unknown as Household;
const sonBox: Basic = {
  id: "s", slot: "lunch", personId: "son", days: ["mon", "tue", "wed", "thu", "fri"],
  picks: [{ key: "m:x", name: "X", kind: "main", foods: [{ canonical: "granola bars", amount: 1, unit: "each", role: "pantry" }] }],
};

type Result = ReturnType<typeof useWeekList>;
let host: HTMLDivElement;
let root: Root;
const seen: { now: Result | null } = { now: null };
function Probe() {
  const list = useWeekList(household, "w1");
  useEffect(() => {
    seen.now = list;
  });
  return null;
}
const last = (): Result => seen.now as Result;
const mount = async () => {
  await act(async () => root.render(<Probe />));
  await act(async () => {});
};

beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  Object.values(q).forEach((f) => f.mockReset());
  q.listBasics.mockResolvedValue([sonBox]);
  q.readDaysOff.mockResolvedValue([]);
  q.readSlots.mockResolvedValue(["dinner"]);
  q.readWeekStart.mockResolvedValue("2026-11-30");
  q.listWeekMeals.mockResolvedValue([] as WeekMeal[]);
  q.listSides.mockResolvedValue([]);
  q.getMeals.mockResolvedValue([tacosRow]);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("useWeekList with the usual breakfasts and lunchboxes", () => {
  it("adds the lunchbox foods to the list", async () => {
    await mount();
    expect(last().error).toBe(false);
    expect(last().items.map((i) => i.canonical)).toEqual(["granola bars"]);
  });

  it("shows the error state, not a cheaper week, when the basics read fails and nothing is cached", async () => {
    q.listBasics.mockRejectedValue(new Error("boom"));
    await mount();
    expect(last().error).toBe(true);
    expect(last().items).toEqual([]);
  });

  it("does the same when the days-off read fails", async () => {
    q.readDaysOff.mockRejectedValue(new Error("boom"));
    await mount();
    expect(last().error).toBe(true);
    expect(last().items).toEqual([]);
  });

  it("does the same when the slots read fails", async () => {
    q.readSlots.mockRejectedValue(new Error("boom"));
    await mount();
    expect(last().error).toBe(true);
    expect(last().items).toEqual([]);
  });

  it("does the same when the week's start cannot be read", async () => {
    q.readWeekStart.mockRejectedValue(new Error("boom"));
    await mount();
    expect(last().error).toBe(true);
    expect(last().items).toEqual([]);
  });

  it("keeps the cached list, lunchbox foods included, and goes offline when the basics read fails", async () => {
    await mount();
    expect(last().items.map((i) => i.canonical)).toEqual(["granola bars"]);
    const cached = Object.entries(localStorage).filter(([, v]) => v.includes("granola bars"));
    expect(cached.length).toBeGreaterThan(0);
    act(() => root.unmount());
    root = createRoot(host);
    q.listBasics.mockRejectedValue(new Error("boom"));
    await mount();
    expect(last().error).toBe(false);
    expect(last().offline).toBe(true);
    expect(last().items.map((i) => i.canonical)).toEqual(["granola bars"]);
  });

  it("buys nothing for a breakfast row when the breakfast slot is off", async () => {
    q.listBasics.mockResolvedValue([]);
    q.listWeekMeals.mockResolvedValue([wm("a", "mon", tacosRow.id, { slot: "breakfast" })]);
    await mount();
    expect(last().items).toEqual([]);
    q.readSlots.mockResolvedValue(["dinner", "breakfast"]);
    await act(async () => last().reload());
    expect(last().items.length).toBeGreaterThan(0);
  });

  it("names the lunchbox as the source, and the rotation follows the week's start", async () => {
    const two: Basic = {
      ...sonBox, days: ["mon"],
      picks: [
        { key: "m:a", name: "A", kind: "main", foods: [{ canonical: "apples", amount: 1, unit: "each", role: "produce" }] },
        { key: "m:b", name: "B", kind: "main", foods: [{ canonical: "bananas", amount: 1, unit: "each", role: "produce" }] },
      ],
    };
    q.listBasics.mockResolvedValue([two]);
    await mount();
    expect(last().items[0].sources).toEqual(["Son’s lunchbox"]);
    const first = last().items.map((i) => i.canonical);
    q.readWeekStart.mockResolvedValue("2026-12-07");
    await act(async () => last().reload());
    expect(last().items.map((i) => i.canonical)).not.toEqual(first);
  });
});
