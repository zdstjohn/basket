// @vitest-environment jsdom
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household, MealRow, Week, WeekMeal } from "@/lib/db/rows";
import type { Day } from "@/lib/domain/weeks";
import { weekStartFor } from "@/lib/domain/weeks";
import { USE_UP_COPY } from "@/lib/use-up/words";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---- The week, as useWeekData gives it.
type WeekState = {
  data: null | {
    week: Week; weekMeals: WeekMeal[]; meals: Map<string, MealRow>; photos: Record<string, string | null>;
    people: { id: string; name: string; age: number; diet: string; appetite: number; dislikes: string[]; allergies: string[] }[];
    lastWeek: { id: string; count: number } | null; busy: { every: Day[]; thisWeek: Day[] };
  };
  error: boolean; changes: number;
};
let week: WeekState;
const reload = vi.fn(async () => {});
const SB = {};
vi.mock("@/components/useWeekData", () => ({
  useWeekData: () => ({ sb: SB, data: week.data, error: week.error, live: false, changes: week.changes, reload }),
}));
let offline = false;
vi.mock("@/components/verdicts/useDinnerToAsk", () => ({ useOffline: () => offline }));

// ---- Realtime: this hook's own subscription.
const subs: { tables: string[]; onChange: () => void; onStatus?: (l: boolean) => void }[] = [];
vi.mock("@/lib/realtime", () => ({
  subscribeHousehold: (_id: string, tables: string[], onChange: () => void, onStatus?: (l: boolean) => void) => {
    subs.push({ tables, onChange, onStatus });
    return () => {};
  },
}));

// ---- Reads and writes.
const listUseUp = vi.fn<(sb: unknown, weekId: string) => Promise<string[]>>();
const addUseUp = vi.fn<(sb: unknown, o: { food: string }) => Promise<"added" | "there" | "full">>();
const removeUseUp = vi.fn<(sb: unknown, weekId: string, foods: string[]) => Promise<void>>();
vi.mock("@/lib/db/queries/use-up", () => ({
  listUseUp: (...a: [unknown, string]) => listUseUp(...a),
  addUseUp: (...a: [unknown, { food: string }]) => addUseUp(...a),
  removeUseUp: (...a: [unknown, string, string[]]) => removeUseUp(...a),
}));
const listPlanMeals = vi.fn<(sb: unknown, h: string) => Promise<MealRow[]>>();
vi.mock("@/lib/db/queries/plan", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/plan")>()),
  listPlanMeals: (...a: [unknown, string]) => listPlanMeals(...a),
}));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: async () => [], listDinnerDates: async () => [] }));
const getMeals = vi.fn<(sb: unknown, ids: string[]) => Promise<MealRow[]>>(async () => []);
vi.mock("@/lib/db/queries/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/meals")>()),
  mealPhotoSrcs: async () => ({}),
  getMeals: (...a: [unknown, string[]]) => getMeals(...a),
}));
const listWeekMeals = vi.fn<(sb: unknown, id: string) => Promise<WeekMeal[]>>(async () => []);
vi.mock("@/lib/db/queries/weeks", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/weeks")>()),
  listWeekMeals: (...a: [unknown, string]) => listWeekMeals(...a),
}));
const cachedUseUp = vi.fn<(h: string, ws: string) => string[] | null>(() => null);
vi.mock("@/lib/use-up/cache", () => ({ cachedUseUp: (h: string, ws: string) => cachedUseUp(h, ws) }));
// The two food actions stay real; only "+" is watched.
const planDinner = vi.fn();
vi.mock("@/lib/use-up/actions", async (orig) => ({
  ...(await orig<typeof import("@/lib/use-up/actions")>()),
  planDinner: (...a: unknown[]) => planDinner(...a),
}));

import { useUseUp } from "@/components/use-up/useUseUp";

type Hook = ReturnType<typeof useUseUp>;
let current: Hook;
const see = (v: Hook) => {
  current = v;
};
function Probe({ household }: { household: Household }) {
  const v = useUseUp(household);
  useLayoutEffect(() => see(v));
  return null;
}

const household = { id: "h1", slots: ["dinner"], week_start: "sun", time_zone: "America/Los_Angeles" } as unknown as Household;
const WEEK_START = weekStartFor(new Date(), "sun", "America/Los_Angeles");
const row = (id: string, name: string, items: string[]): MealRow =>
  ({
    id, name, base_servings: 4, everyone_vegetarian: false, is_favorite: true, person_changes: null, veg_swap: null,
    times_planned: 1, photo_preview: null, photo_width: null,
    ingredients: items.map((canonical) => ({ canonical, display: canonical, qty: 1, unit: "", role: "produce" })),
  }) as unknown as MealRow;
const loaded = (): WeekState["data"] => ({
  week: { id: "w1", week_start: WEEK_START } as Week,
  weekMeals: [], meals: new Map(), photos: {}, people: [], lastWeek: null, busy: { every: [], thisWeek: [] },
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let host: HTMLDivElement;
let root: Root;
const mount = async () => {
  await act(async () => root.render(<Probe household={household} />));
  await act(async () => {});
};
beforeEach(() => {
  week = { data: loaded(), error: false, changes: 0 };
  offline = false;
  subs.length = 0;
  [listUseUp, addUseUp, removeUseUp, listPlanMeals, planDinner, reload, cachedUseUp, getMeals, listWeekMeals].forEach((f) => f.mockReset());
  listPlanMeals.mockResolvedValue([]);
  getMeals.mockResolvedValue([]);
  listWeekMeals.mockResolvedValue([]);
  cachedUseUp.mockReturnValue(null);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("useUseUp: loading", () => {
  it("reads the foods and ranks the saved dinners that use them", async () => {
    listUseUp.mockResolvedValue(["zucchini"]);
    listPlanMeals.mockResolvedValue([row("m1", "Pizza", ["zucchini"]), row("m2", "Tacos", ["beef"])]);
    await mount();
    expect(current.state).toBe("ready");
    expect(current.foods).toEqual(["zucchini"]);
    expect(current.dinners.map((d) => d.row.id)).toEqual(["m1"]);
  });

  it("owns one subscription, to week_use_up only", async () => {
    listUseUp.mockResolvedValue([]);
    await mount();
    expect(subs.map((s) => s.tables)).toEqual([["week_use_up"]]);
    await act(async () => subs[0].onStatus?.(true));
    expect(current.live).toBe(true);
  });

  it("opened with no signal: this phone's cached foods, read-only, no dinners", async () => {
    week = { data: null, error: true, changes: 0 };
    offline = true;
    cachedUseUp.mockReturnValue(["brie"]);
    listPlanMeals.mockResolvedValue([row("m1", "Brie toast", ["brie"])]);
    await mount();
    expect(current.state).toBe("offline-cached");
    expect(cachedUseUp).toHaveBeenCalledWith("h1", WEEK_START);
    expect(current.foods).toEqual(["brie"]);
    expect(current.dinners).toEqual([]);
    expect(current.recent).toEqual([]);
  });

  it("a load that fails while online → failed", async () => {
    week = { data: null, error: true, changes: 0 };
    await mount();
    expect(current.state).toBe("failed");
  });

  it("a signal lost after loading stays ready, offline", async () => {
    listUseUp.mockResolvedValue([]);
    await mount();
    offline = true;
    await act(async () => root.render(<Probe household={household} />));
    expect(current.state).toBe("ready");
    expect(current.offline).toBe(true);
  });
});

describe("useUseUp: recent taps", () => {
  it("this week's cooked dinners in week order, then last week's; held meals are not read again", async () => {
    listUseUp.mockResolvedValue(["zucchini"]);
    const held = row("m1", "Soup", ["leeks"]);
    const tue = row("m2", "Salad", ["spinach"]);
    const old = row("m3", "Stir fry", ["broccolini", "zucchini"]);
    const wm = (id: string, day: Day, meal: string, leftover: string | null = null) =>
      ({ id, day, slot: "dinner", meal_id: meal, leftover_of: leftover }) as unknown as WeekMeal;
    const d = loaded()!;
    d.weekMeals = [wm("a", "wed", "m1"), wm("b", "mon", "m2"), wm("c", "thu", "m1", "a")];
    d.meals = new Map([["m1", held], ["m2", tue]]);
    d.lastWeek = { id: "w0", count: 2 };
    week = { data: d, error: false, changes: 0 };
    listWeekMeals.mockResolvedValue([wm("x", "fri", "m3"), wm("y", "sat", "m1")]);
    getMeals.mockResolvedValue([old]);
    await mount();
    expect(current.recent).toEqual(["spinach", "leeks", "broccolini"]);
    expect(listWeekMeals).toHaveBeenCalledTimes(1);
    expect(getMeals).toHaveBeenCalledWith(SB, ["m3"]);
    // A change on the household does not read last week again.
    week = { ...week, changes: 1 };
    await act(async () => root.render(<Probe household={household} />));
    expect(listWeekMeals).toHaveBeenCalledTimes(1);
  });
});

describe("useUseUp: two food changes in flight never overwrite each other", () => {
  it("an add and a remove answering out of order both hold", async () => {
    listUseUp.mockResolvedValue(["zucchini", "brie"]);
    await mount();
    const add = deferred<"added">();
    const remove = deferred<void>();
    addUseUp.mockReturnValue(add.promise);
    removeUseUp.mockReturnValue(remove.promise);
    // Every re-read fails, so only the actions' answers move the list.
    listUseUp.mockRejectedValue(new Error("offline"));

    let pAdd!: Promise<string | null>;
    let pRemove!: Promise<string | null>;
    await act(async () => {
      pAdd = current.add("spinach");
      pRemove = current.remove("zucchini");
    });
    await act(async () => {
      remove.resolve();
      await pRemove;
    });
    expect(current.foods).toEqual(["brie"]);
    await act(async () => {
      add.resolve("added");
      await pAdd;
    });
    expect(current.foods).toEqual(["brie", "spinach"]);
  });

  it("two removes in flight both come off", async () => {
    listUseUp.mockResolvedValue(["zucchini", "brie", "kale"]);
    await mount();
    const a = deferred<void>();
    const b = deferred<void>();
    removeUseUp.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    listUseUp.mockRejectedValue(new Error("offline"));
    let p1!: Promise<string | null>;
    let p2!: Promise<string | null>;
    await act(async () => {
      p1 = current.remove("zucchini");
      p2 = current.remove("kale");
    });
    await act(async () => {
      b.resolve();
      a.resolve();
      await Promise.all([p1, p2]);
    });
    expect(current.foods).toEqual(["brie"]);
  });

  it("a re-read that started before a write answered never undoes it", async () => {
    listUseUp.mockResolvedValue(["zucchini"]);
    await mount();
    const stale = deferred<string[]>();
    listUseUp.mockReturnValueOnce(stale.promise).mockResolvedValue(["zucchini", "spinach"]);
    // The other phone changed something: a re-read goes out and is slow.
    await act(async () => subs[0].onChange());
    addUseUp.mockResolvedValue("added");
    await act(async () => {
      await current.add("spinach");
    });
    expect(current.foods).toEqual(["zucchini", "spinach"]);
    // The slow read answers with the list from before the add.
    await act(async () => stale.resolve(["zucchini"]));
    expect(current.foods).toEqual(["zucchini", "spinach"]);
  });

  it("a failed write says so and changes nothing", async () => {
    listUseUp.mockResolvedValue(["zucchini"]);
    await mount();
    removeUseUp.mockRejectedValue(new Error("boom"));
    let say: string | null = null;
    await act(async () => {
      say = await current.remove("zucchini");
    });
    expect(say).toBe(USE_UP_COPY.failed);
    expect(current.foods).toEqual(["zucchini"]);
  });

  it("at 12 foods a remove still goes through", async () => {
    const twelve = ["a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1", "i1", "j1", "k1", "l1"].map((s) => `food ${s.replace(/\d/, "")}`);
    listUseUp.mockResolvedValue(twelve);
    await mount();
    removeUseUp.mockResolvedValue();
    listUseUp.mockResolvedValue(twelve.slice(1));
    await act(async () => {
      await current.remove(twelve[0]);
    });
    expect(removeUseUp).toHaveBeenCalledWith({}, "w1", [twelve[0]]);
    expect(current.foods).toEqual(twelve.slice(1));
  });
});

describe("useUseUp: the server's answer and the week boundary", () => {
  it("That’s already here. from the server reads the foods again, so the other phone's chip shows", async () => {
    listUseUp.mockResolvedValue([]);
    await mount();
    addUseUp.mockResolvedValue("there");
    listUseUp.mockResolvedValue(["zucchini"]);
    let say: string | null = null;
    await act(async () => {
      say = await current.add("zucchini");
    });
    await act(async () => {});
    expect(say).toBe(USE_UP_COPY.repeat);
    expect(current.foods).toEqual(["zucchini"]);
  });

  it("That’s 12. from the server reads the foods again", async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `food ${"abcdefghijk"[i]}`);
    listUseUp.mockResolvedValue(eleven);
    await mount();
    addUseUp.mockResolvedValue("full");
    listUseUp.mockResolvedValue([...eleven, "food l"]);
    await act(async () => {
      await current.add("food m");
    });
    await act(async () => {});
    expect(current.foods).toHaveLength(12);
  });

  it("a new week never shows last week's foods, even while its read is out or after it fails", async () => {
    listUseUp.mockResolvedValue(["zucchini"]);
    await mount();
    expect(current.foods).toEqual(["zucchini"]);
    listUseUp.mockRejectedValue(new Error("offline"));
    week = { ...week, data: { ...loaded()!, week: { id: "w2", week_start: WEEK_START } as Week } };
    await mount();
    expect(current.foods).toEqual([]);
    expect(current.state).toBe("failed");
  });
});

describe("useUseUp: an acknowledged warning stays with its dinner", () => {
  it("a key shown for one dinner never acknowledges another", async () => {
    listUseUp.mockResolvedValue(["brie"]);
    const a = row("mA", "Brie toast", ["brie"]);
    const b = row("mB", "Brie pasta", ["brie"]);
    listPlanMeals.mockResolvedValue([a, b]);
    await mount();
    planDinner.mockResolvedValueOnce({ warn: { name: a.name, flags: [], people: [], key: "K" } });
    await act(async () => {
      await current.plan(a);
    });
    planDinner.mockResolvedValue({ say: "x" });
    await act(async () => {
      await current.plan(b, "K");
    });
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: b, acknowledged: undefined });
    // Only the warning shown last can be acknowledged, and only for its own dinner.
    planDinner.mockResolvedValueOnce({ warn: { name: a.name, flags: [], people: [], key: "K" } });
    await act(async () => {
      await current.plan(a);
    });
    await act(async () => {
      await current.plan(a, "K");
    });
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ row: a, acknowledged: "K" });
  });

  it("a key never shown is never passed on", async () => {
    listUseUp.mockResolvedValue(["brie"]);
    const a = row("mA", "Brie toast", ["brie"]);
    listPlanMeals.mockResolvedValue([a]);
    await mount();
    planDinner.mockResolvedValue({ say: "x" });
    await act(async () => {
      await current.plan(a, "made-up");
    });
    expect(planDinner.mock.calls.at(-1)?.[1]).toMatchObject({ acknowledged: undefined });
  });
});
