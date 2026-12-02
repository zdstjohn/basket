// @vitest-environment jsdom
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household, MealRow, Week, WeekMeal } from "@/lib/db/rows";
import type { Sale, StoreRow } from "@/lib/domain/sales";
import type { Day } from "@/lib/domain/weeks";
import { weekStartFor } from "@/lib/domain/weeks";
import type { SalesView } from "@/lib/sales/view";
import { SALES_COPY } from "@/lib/sales/words";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// ---- The week, as useWeekData gives it.
type People = { id: string; name: string; age: number; diet: string; appetite: number; dislikes: string[]; allergies: string[] }[];
type WeekState = {
  data: null | {
    week: Week; weekMeals: WeekMeal[]; meals: Map<string, MealRow>; photos: Record<string, string | null>;
    people: People; lastWeek: { id: string; count: number } | null; busy: { every: Day[]; thisWeek: Day[] };
  };
  error: boolean; changes: number;
};
let week: WeekState;
const reloadWeek = vi.fn(async () => {});
const SB = {};
vi.mock("@/components/useWeekData", () => ({
  useWeekData: () => ({ sb: SB, data: week.data, error: week.error, live: false, changes: week.changes, reload: reloadWeek }),
}));

// ---- The one sales read.
let sales: SalesView;
const salesReload = vi.fn();
vi.mock("@/components/sales/useStoreSales", () => ({ useStoreSales: () => ({ ...sales, reload: salesReload }) }));

// ---- Reads.
const listPlanMeals = vi.fn<(sb: unknown, h: string) => Promise<MealRow[]>>();
vi.mock("@/lib/db/queries/plan", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/plan")>()),
  listPlanMeals: (...a: [unknown, string]) => listPlanMeals(...a),
}));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: async () => [], listDinnerDates: async () => [] }));
vi.mock("@/lib/db/queries/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/meals")>()),
  mealPhotoSrcs: async () => ({}),
}));
vi.mock("@/lib/db/queries/list", () => ({ listAlwaysHave: async () => [] }));
vi.mock("@/lib/db/queries/use-up", () => ({ listUseUp: async () => [] }));

// ---- What reaches saleDinners.
const dinnersCalls: string[][] = [];
vi.mock("@/lib/sales/dinners", async (orig) => {
  const real = await orig<typeof import("@/lib/sales/dinners")>();
  return {
    ...real,
    saleDinners: (...a: Parameters<typeof real.saleDinners>) => {
      dinnersCalls.push(a[2].map((s) => s.food));
      return real.saleDinners(...a);
    },
  };
});

// ---- "+" is watched.
const planDinner = vi.fn();
vi.mock("@/lib/use-up/actions", async (orig) => ({
  ...(await orig<typeof import("@/lib/use-up/actions")>()),
  planDinner: (...a: unknown[]) => planDinner(...a),
}));

import { SalesScreen } from "@/components/sales/SalesScreen";
import { useSalesScreen } from "@/components/sales/useSalesScreen";

type Hook = ReturnType<typeof useSalesScreen>;
let current: Hook;
const see = (v: Hook) => {
  current = v;
};
function Probe({ household }: { household: Household }) {
  const v = useSalesScreen(household);
  useLayoutEffect(() => see(v));
  return null;
}

const household = { id: "h1", slots: ["dinner"], week_start: "sun", time_zone: "America/Los_Angeles", kroger_location_id: "70100112" } as unknown as Household;
const WEEK_START = weekStartFor(new Date(), "sun", "America/Los_Angeles");
const people: People = [
  { id: "mom", name: "Mom", age: 38, diet: "vegetarian", appetite: 1, dislikes: [], allergies: [] },
  { id: "kid", name: "Daughter", age: 6, diet: "none", appetite: 0.6, dislikes: [], allergies: ["peanuts"] },
];
const loaded = (): WeekState["data"] => ({
  week: { id: "w1", week_start: WEEK_START } as Week,
  weekMeals: [], meals: new Map(), photos: {}, people, lastWeek: null, busy: { every: [], thisWeek: [] },
});
const meal = (id: string, name: string, items: [string, string][]): MealRow =>
  ({
    id, name, base_servings: 4, everyone_vegetarian: false, is_favorite: true, person_changes: null,
    veg_swap: { canonical: "tofu", display: "tofu", qty: 1, unit: "block", role: "veg_protein" },
    times_planned: 1, photo_preview: null, photo_width: null, source_url: null,
    ingredients: items.map(([canonical, role]) => ({ canonical, display: canonical, qty: 2, unit: "lb", role })),
  }) as unknown as MealRow;

const today = new Date().toISOString().slice(0, 10);
function storeRow(food: string, regular: number, promo: number): StoreRow {
  return {
    food, upc: `u-${food}`, name: food, sizeText: "1 lb", size: null,
    soldBy: "WEIGHT", regularCents: regular, promoCents: promo, seenOn: today, history: [regular, regular, regular, regular],
  };
}
const sale = (food: string, regular: number, promo: number, kindMiss = false): Sale => ({
  food, row: storeRow(food, regular, promo), saleCents: promo, usualCents: regular, offCents: regular - promo,
  thin: false, weeks: 4, kindMiss,
});
const thighs = sale("chicken thighs", 399, 299);
const salt = sale("salt", 299, 149); // a pantry basic
const onions = sale("onions", 199, 159); // under 50¢ off
const milk = sale("milk", 499, 349, true); // another kind than the household buys
const ready = (): SalesView => ({
  state: "ready", sales: [thighs, onions, milk, salt], rows: [thighs.row, onions.row, milk.row, salt.row],
  checkedOn: today, current: true, thin: false, offline: false,
});

const stew = meal("m1", "Chicken stew", [["chicken thighs", "meat"], ["onions", "produce"], ["salt", "pantry"]]);
const soup = meal("m2", "Onion soup", [["onions", "produce"], ["milk", "dairy"], ["salt", "pantry"]]);
const peanut = meal("m3", "Peanut chicken", [["chicken thighs", "meat"], ["peanuts", "pantry"]]);

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  week = { data: loaded(), error: false, changes: 0 };
  sales = ready();
  dinnersCalls.length = 0;
  [listPlanMeals, planDinner, reloadWeek, salesReload].forEach((f) => f.mockReset());
  listPlanMeals.mockResolvedValue([stew, soup, peanut]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const mount = async (el: React.ReactElement = <Probe household={household} />) => {
  await act(async () => root.render(el));
  await act(async () => {});
};

describe("useSalesScreen: only headline sales of the household's kind", () => {
  it("a kind miss, a pantry basic and a sale under 50¢ never reach saleDinners", async () => {
    await mount();
    expect(dinnersCalls.length).toBeGreaterThan(0);
    for (const foods of dinnersCalls) expect(foods).toEqual(["chicken thighs"]);
    expect(current.dinners?.map((d) => d.row.id)).toEqual(["m1", "m3"]);
    for (const d of current.dinners ?? []) expect(d.saving.foods).toEqual(["chicken thighs"]);
  });

  it("nor the food list, nor any dinner line on the screen", async () => {
    await mount(<SalesScreen household={household} />);
    const rows = [...host.querySelectorAll("[data-testid=sale-row]")].map((r) => r.getAttribute("aria-label")?.split(",")[0]);
    expect(rows).toEqual(["Chicken thighs"]);
    expect(host.textContent).toContain("1 food");
    expect(host.textContent).not.toMatch(/\bsalt\b|\bonions\b|\bmilk\b/i);
  });
});

describe("useSalesScreen: an allergen dinner goes through the acknowledgement guard", () => {
  it("the first + gets the warning; only Add anyway for that same dinner sends its key", async () => {
    await mount();
    planDinner.mockResolvedValueOnce({ warn: { name: peanut.name, flags: [], people: [], key: "K" } });
    await act(async () => void (await current.plan(peanut)));
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: peanut, acknowledged: undefined });

    // A key for another dinner is never passed on.
    planDinner.mockResolvedValueOnce({ say: "x" });
    await act(async () => void (await current.plan(stew, "K")));
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: stew, acknowledged: undefined });

    planDinner.mockResolvedValueOnce({ warn: { name: peanut.name, flags: [], people: [], key: "K" } });
    await act(async () => void (await current.plan(peanut)));
    // A made-up key is never passed on either.
    planDinner.mockResolvedValueOnce({ warn: { name: peanut.name, flags: [], people: [], key: "K" } });
    await act(async () => void (await current.plan(peanut, "other")));
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: peanut, acknowledged: undefined });
    planDinner.mockResolvedValueOnce({ say: "Added Peanut chicken." });
    await act(async () => void (await current.plan(peanut, "K")));
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: peanut, acknowledged: "K" });
  });
});

describe("useSalesScreen: a failed week read", () => {
  it("gives the error state, and Try again reads the week, the sales and the dinners again", async () => {
    week = { data: null, error: true, changes: 0 };
    await mount();
    expect(current.dinners).toBeNull();
    expect(current.dinnersFailed).toBe(true);
    const reads = listPlanMeals.mock.calls.length;
    act(() => current.view.reload());
    expect(reloadWeek).toHaveBeenCalled();
    expect(salesReload).toHaveBeenCalled();
    await act(async () => {});
    expect(listPlanMeals.mock.calls.length).toBeGreaterThan(reads);
  });

  it("online: the screen shows the error with Try again under the dinners heading", async () => {
    week = { data: null, error: true, changes: 0 };
    await mount(<SalesScreen household={household} />);
    const banner = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === SALES_COPY.tryAgain);
    expect(banner).toBeDefined();
    expect(host.textContent).toContain(SALES_COPY.loadFailed);
    await act(async () => banner!.click());
    expect(reloadWeek).toHaveBeenCalled();
  });

  it("offline: the dinners block stays empty", async () => {
    week = { data: null, error: true, changes: 0 };
    sales = { ...ready(), offline: true };
    await mount(<SalesScreen household={household} />);
    expect(host.textContent).not.toContain(SALES_COPY.loadFailed);
    expect(host.querySelector("[data-testid=sale-dinner]")).toBeNull();
  });
});
