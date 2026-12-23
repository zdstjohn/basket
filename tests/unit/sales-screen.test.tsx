// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Sale, StoreRow } from "@/lib/domain/sales";
import type { Person } from "@/lib/domain/types";
import type { SaleDinner } from "@/lib/sales/dinners";
import { offlineLine, SALES_COPY, staleLine, storeLine } from "@/lib/sales/words";
import type { PlanShow } from "@/lib/use-up/actions";
import { USE_UP_COPY } from "@/lib/use-up/words";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

type Hook = import("@/components/sales/useSalesScreen").SalesScreenData;
let hook: Hook;
vi.mock("@/components/sales/useSalesScreen", () => ({ useSalesScreen: () => hook }));

import { SalesScreen } from "@/components/sales/SalesScreen";

const household = { id: "h1", slots: ["dinner"], week_start: "sun", time_zone: "America/Los_Angeles" } as unknown as Household;
const mom: Person = { id: "p-m", name: "Mom", age: 38, diet: "vegetarian", appetite: 1, dislikes: [], allergies: [] };
const dad: Person = { id: "p-f", name: "Dad", age: 40, diet: "none", appetite: 1, dislikes: [], allergies: [] };
const daughter: Person = { id: "p-d", name: "Daughter", age: 6, diet: "none", appetite: 0.6, dislikes: [], allergies: ["peanuts"] };
const people = [mom, dad, daughter];

const meal = (id: string, name: string, items: [string, string][], swap: string | null = null): MealRow =>
  ({
    id, name, base_servings: 4, everyone_vegetarian: false, is_favorite: true, person_changes: null,
    veg_swap: swap ? { canonical: swap, display: swap, qty: 1, unit: "can" } : null,
    times_planned: 2, photo_preview: null, photo_width: null, source_url: "https://example.com/r",
    ingredients: items.map(([canonical, role]) => ({ canonical, display: canonical, qty: 1, unit: "", role })),
  }) as unknown as MealRow;

const jambalaya = meal("m1", "Chicken sausage jambalaya", [["chicken thighs", "meat"], ["bell peppers", "produce"]], "kidney beans");
const fajitas = meal("m2", "Chicken fajitas", [["chicken thighs", "meat"], ["bell peppers", "produce"]], "black beans");
const peanut = meal("m3", "Peanut chicken", [["chicken thighs", "meat"], ["peanuts", "pantry"]], "tofu");
const stirFry = meal("m4", "Pepper stir fry", [["bell peppers", "produce"], ["tofu", "veg_protein"]]);

function row(o: Partial<StoreRow> & { food: string }): StoreRow {
  return {
    upc: `u-${o.food}`, name: o.food, sizeText: "", size: null, soldBy: "UNIT", regularCents: 0, promoCents: null,
    seenOn: "2026-11-25", history: [], ...o,
  };
}
const thighs: Sale = {
  food: "chicken thighs",
  row: row({ food: "chicken thighs", name: "Foster Farms bone-in chicken thighs", soldBy: "WEIGHT", regularCents: 299, promoCents: 199, history: [299, 299, 299, 299] }),
  saleCents: 199, usualCents: 299, offCents: 100, thin: false, weeks: 4, kindMiss: false,
};
const peppers: Sale = {
  food: "bell peppers",
  row: row({ food: "bell peppers", name: "Red bell pepper", sizeText: "1 ct", size: { amount: 1, kind: "count", base: "each" }, regularCents: 149, promoCents: 99 }),
  saleCents: 99, usualCents: 149, offCents: 50, thin: true, weeks: 0, kindMiss: false,
};

const dinner = (r: MealRow, cents: number, foods: string[], parts: SaleDinner["saving"]["parts"] = []): SaleDinner => ({
  row: r, saving: { cents, foods, parts },
});
const thighPart = { food: "chicken thighs", cents: 240, amount: 2.4, weight: true };
const pepperPart = { food: "bell peppers", cents: 150, amount: 3, weight: false };

function base(): Hook {
  return {
    view: {
      state: "ready", sales: [thighs, peppers], rows: [thighs.row, peppers.row], checkedOn: "2026-11-25", current: true,
      thin: true, offline: false, reload: vi.fn(),
    },
    dinners: [
      dinner(jambalaya, 400, ["chicken thighs", "bell peppers"], [thighPart, pepperPart]),
      dinner(fajitas, 300, ["chicken thighs", "bell peppers"], [{ ...thighPart, cents: 160, amount: 1.6 }, pepperPart]),
      dinner(peanut, 200, ["chicken thighs"], [{ ...thighPart, cents: 200, amount: 2 }]),
      dinner(stirFry, 75, ["bell peppers"], [{ ...pepperPart, cents: 75, amount: 1.5 }]),
    ],
    photos: {}, people, verdicts: [], dinnerDates: [], today: "2026-11-26", slot: "dinner",
    nextNight: "wed", everyNightPlanned: false, locationName: "Fred Meyer - Tacoma-Sprague",
    plan: vi.fn(async (): Promise<PlanShow> => ({ say: "Added Chicken fajitas to Wednesday." })),
  };
}

let host: HTMLDivElement;
let root: Root;
const render = async () => {
  await act(async () => root.render(<SalesScreen household={household} />));
};
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T & HTMLElement>(sel);
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const button = (text: string) => all("button").find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => {
  await act(async () => (el as HTMLElement).click());
};
const openRow = async (food: string) => {
  await click(all("[data-testid=sale-row]").find((r) => r.textContent?.startsWith(food)));
};
const sheet = () => q("dialog[open]");

beforeEach(() => {
  hook = base();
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
});

describe("SalesScreen states", () => {
  const state = (s: Hook["view"]["state"]) => {
    hook.view = { ...hook.view, state: s, sales: [], rows: [], checkedOn: null, current: false, thin: false };
  };

  it("no store: the card and Open Household", async () => {
    state("no_store");
    await render();
    expect(q("h1")?.textContent).toBe("On sale this week");
    expect(host.textContent).toContain(SALES_COPY.noStoreTitle);
    expect(host.textContent).toContain(SALES_COPY.noStoreBody);
    const link = all("a").find((a) => a.textContent === SALES_COPY.openHousehold);
    expect(link?.getAttribute("href")).toBe("/household#stores");
    expect(all("[data-testid=sale-row]")).toHaveLength(0);
  });

  it("no prices yet, and nothing really on sale", async () => {
    state("none_yet");
    await render();
    expect(host.textContent).toContain(SALES_COPY.noneYetTitle);
    expect(host.textContent).toContain(SALES_COPY.noneYetBody);
    state("nothing");
    hook.view.checkedOn = "2026-11-25";
    hook.view.current = true;
    await render();
    expect(host.textContent).toContain(SALES_COPY.nothingTitle);
    expect(host.textContent).toContain(SALES_COPY.nothingBody);
  });

  it("nothing on sale in old prices: never “Nothing is really on sale this week.”, but when we check next (M1)", async () => {
    state("nothing");
    hook.view.checkedOn = "2026-11-11";
    await render();
    expect(host.textContent).not.toContain(SALES_COPY.nothingTitle);
    expect(host.textContent).not.toContain(SALES_COPY.nothingBody);
    expect(host.textContent).toContain(SALES_COPY.noneYetBody);
    expect(host.textContent).toContain(staleLine("2026-11-11"));
  });

  it("sales that are only pantry basics, under 50¢ or another kind count as nothing, and are named nowhere", async () => {
    hook.view.sales = [
      { ...peppers, kindMiss: true },
      { ...thighs, food: "olive oil", offCents: 200 },
      { ...thighs, food: "carrots", offCents: 30 },
    ];
    hook.dinners = [];
    await render();
    expect(host.textContent).toContain(SALES_COPY.nothingTitle);
    expect(host.textContent).not.toMatch(/bell peppers|olive oil|carrots/i);
  });

  it("a failed read says so, and Try again reloads", async () => {
    state("error");
    await render();
    expect(host.textContent).toContain(SALES_COPY.loadFailed);
    await click(button(SALES_COPY.tryAgain));
    expect(hook.view.reload).toHaveBeenCalledTimes(1);
  });

  it("loading: grey rows under each heading", async () => {
    state("loading");
    await render();
    expect(host.textContent).toContain("Loading sales");
    expect(host.textContent).toContain(SALES_COPY.dinners);
    expect(host.textContent).toContain(SALES_COPY.foods);
    expect(all(".bk-skeleton").length).toBeGreaterThanOrEqual(6);
  });
});

describe("SalesScreen ready", () => {
  it("the store line, the thin line, the foods heading with its count, and the rule", async () => {
    await render();
    expect(host.textContent).toContain(storeLine(hook.locationName, "2026-11-25", "2026-11-26", ["FRED"]));
    expect(host.textContent).toContain("Fred Meyer · Tacoma-Sprague · prices checked Wednesday");
    expect(host.textContent).toContain(SALES_COPY.thin);
    expect(host.textContent).toContain("What’s on sale");
    expect(host.textContent).toContain("2 foods");
    expect(host.textContent).toContain(SALES_COPY.rule);
    expect(host.textContent).toContain("Meat and seafood");
    expect(host.textContent).toContain("Produce");
  });

  it("no thin line when every sale has an earlier week", async () => {
    hook.view.sales = [thighs, { ...peppers, weeks: 2 }];
    await render();
    expect(host.textContent).not.toContain(SALES_COPY.thin);
  });

  it("three dinners, then Show all 4, then all four", async () => {
    await render();
    expect(all("[data-testid=sale-dinner]")).toHaveLength(3);
    await click(button("Show all 4"));
    expect(all("[data-testid=sale-dinner]")).toHaveLength(4);
    expect(button("Show all 4")).toBeUndefined();
  });

  it("each dinner says what it saves, and Mom’s swap", async () => {
    await render();
    expect(all("[data-testid=sale-saves]")[0].textContent).toBe("Saves about $4 · chicken thighs, bell peppers");
    const jam = all("[data-testid=sale-dinner]").find((d) => d.textContent?.includes("Chicken sausage jambalaya"));
    expect(jam?.querySelector("[data-testid=sale-note]")?.textContent).toBe("Mom: kidney beans instead");
  });

  it("+ plans the dinner through plan", async () => {
    await render();
    const plus = all("[data-testid=sale-dinner]")[1].querySelector("button");
    expect(plus?.disabled).toBe(false);
    await click(plus);
    expect(hook.plan).toHaveBeenCalledWith(fajitas, undefined);
    expect(q("[data-testid=sales-plan]")?.textContent).toContain("Added Chicken fajitas to Wednesday.");
  });

  it("a food’s row reads its price, and opens its sheet", async () => {
    await render();
    const r = all("[data-testid=sale-row]").find((x) => x.textContent?.startsWith("Chicken thighs"))!;
    expect(r.tagName).toBe("BUTTON");
    expect(r.textContent).toContain("$1.99 a lb");
    expect(r.textContent).toContain("usually $2.99");
    expect(r.getAttribute("aria-label")).toMatch(/Chicken thighs.*\$1\.99 a lb.*usually \$2\.99/);
    await openRow("Chicken thighs");
    const s = sheet()!;
    expect(s).not.toBeNull();
    expect(s.textContent).toContain("Foster Farms bone-in chicken thighs · sold by the pound");
    expect(s.textContent).toContain("This week");
    expect(s.textContent).toContain("Usually");
    expect(s.textContent).toContain("Usual price is the middle of what it cost over the last 4 weeks at your store.");
    expect(s.textContent).toContain(SALES_COPY.yourDinners);
    expect(s.textContent).toContain("Saves about $2 · 2.4 lb for your family");
    expect(s.textContent).toContain("Mom: kidney beans instead");
    const search = [...s.querySelectorAll("a")].find((a) => a.textContent?.includes("Search recipes with chicken thighs"));
    expect(search?.getAttribute("href")).toBe("/week/add?day=wed&slot=dinner&q=chicken%20thighs");
    expect(s.textContent).toContain("Opens Wednesday’s search with it typed in.");
    // No "+" in the sheet (ruled).
    expect([...s.querySelectorAll("button")].some((b) => b.getAttribute("aria-label")?.startsWith("Add "))).toBe(false);
  });

  it("the sheet lists only the dinners that use the food, and an allergen dinner keeps its allergy line", async () => {
    await render();
    await openRow("Chicken thighs");
    const rows = [...sheet()!.querySelectorAll<HTMLElement>("[data-testid=sale-sheet-dinner]")];
    expect(rows.map((r) => r.querySelector("[data-testid=sale-sheet-name]")?.textContent)).toEqual([
      "Chicken sausage jambalaya", "Chicken fajitas", "Peanut chicken",
    ]);
    expect(rows[2].textContent).toMatch(/allergy/i);
  });

  it("a food no dinner uses has no dinners heading in its sheet", async () => {
    hook.dinners = [dinner(jambalaya, 240, ["chicken thighs"], [thighPart])];
    await render();
    await openRow("Bell peppers");
    expect(sheet()!.textContent).not.toContain(SALES_COPY.yourDinners);
    expect(sheet()!.textContent).toContain("This is the first week we’ve watched this");
  });

  it("no dinners: says so", async () => {
    hook.dinners = [];
    await render();
    expect(host.textContent).toContain(SALES_COPY.noDinners);
  });

  it("while the dinners load: grey rows under the dinners heading", async () => {
    hook.dinners = null;
    await render();
    expect(all("[data-testid=sale-dinner]")).toHaveLength(0);
    expect(all(".bk-skeleton").length).toBeGreaterThan(0);
    expect(all("[data-testid=sale-row]")).toHaveLength(2);
  });
});

describe("SalesScreen honesty", () => {
  it("not current: the stale line, no saving, no thin line; the foods are named with On sale:", async () => {
    hook.view = { ...hook.view, current: false, checkedOn: "2026-11-11" };
    hook.dinners = [dinner(jambalaya, 0, ["chicken thighs", "bell peppers"])];
    await render();
    expect(host.textContent).toContain(staleLine("2026-11-11"));
    expect(host.textContent).not.toContain("Saves about");
    expect(host.textContent).not.toContain(SALES_COPY.thin);
    expect(all("[data-testid=sale-saves]")[0].textContent).toBe("On sale: chicken thighs, bell peppers");
    await openRow("Chicken thighs");
    expect(sheet()!.textContent).not.toContain("Saves about");
    expect(sheet()!.textContent).not.toContain("for your family");
    // M1: last week's price is not "This week".
    expect(sheet()!.textContent).toContain(SALES_COPY.lastChecked);
    expect(sheet()!.textContent).not.toContain(SALES_COPY.thisWeek);
  });

  it("the thin line shows only for a sale with no earlier week (I3)", async () => {
    hook.view.sales = [thighs, { ...peppers, weeks: 1 }];
    await render();
    expect(host.textContent).not.toContain(SALES_COPY.thin);
    hook.view.sales = [thighs, { ...peppers, weeks: 0 }];
    await render();
    expect(host.textContent).toContain(SALES_COPY.thin);
  });

  it("one earlier week: the sheet says what it cost the last time (Task 11 review)", async () => {
    hook.view.sales = [thighs, { ...peppers, weeks: 1 }];
    await render();
    await openRow("Bell peppers");
    expect(sheet()!.textContent).toContain("Usual price is what it cost the last time we saw it at your store.");
    expect(sheet()!.textContent).not.toContain("first week");
  });

  it("no open night: no search link, the full-week sentence, every + off", async () => {
    hook.nextNight = null;
    hook.everyNightPlanned = true;
    await render();
    expect(host.textContent).toContain(USE_UP_COPY.fullWeek);
    for (const d of all("[data-testid=sale-dinner]")) expect(d.querySelector("button")?.disabled).toBe(true);
    await openRow("Chicken thighs");
    expect([...sheet()!.querySelectorAll("a")].some((a) => a.textContent?.includes("Search recipes"))).toBe(false);
  });

  it("offline: the offline line, every + off", async () => {
    hook.view = { ...hook.view, offline: true };
    await render();
    expect(host.textContent).toContain(offlineLine("2026-11-25", "2026-11-26"));
    expect(host.textContent).toContain("You’re offline. These are the prices from Wednesday.");
    const plus = all("[data-testid=sale-dinner]").map((d) => d.querySelector("button"));
    expect(plus.length).toBeGreaterThan(0);
    for (const b of plus) expect(b?.disabled).toBe(true);
  });

  it("an allergen food is listed after the others, as view.sales has it", async () => {
    const peanuts: Sale = { ...peppers, food: "peanuts", weeks: 3, row: row({ food: "peanuts", name: "Roasted peanuts", regularCents: 399, promoCents: 299 }), saleCents: 299, usualCents: 399, offCents: 100 };
    hook.view.sales = [thighs, peppers, peanuts];
    await render();
    const foods = all("[data-testid=sale-row]").map((r) => r.getAttribute("aria-label")?.split(",")[0]);
    expect(foods).toEqual(["Chicken thighs", "Bell peppers", "Peanuts"]);
  });

  it("an aisle title never repeats: an allergen food joins its aisle, listed last in it", async () => {
    hook.people = [mom, dad, { ...daughter, allergies: ["peanuts", "mushrooms"] }];
    const sale = (food: string, name: string): Sale => ({
      ...thighs, food, weeks: 4, thin: false,
      row: row({ food, name, regularCents: 399, promoCents: 299, history: [399, 399, 399, 399] }),
      saleCents: 299, usualCents: 399, offCents: 100,
    });
    const mushrooms = sale("mushrooms", "White mushrooms");
    const milk = sale("milk", "Whole milk");
    // As the view orders them: aisles in walking order, then the allergen food last of all.
    hook.view.sales = [thighs, peppers, milk, mushrooms];
    await render();
    const headings = all("h3").map((h) => h.textContent);
    expect(headings).toEqual(["Meat and seafood", "Produce", "Dairy and eggs"]);
    const produce = all("h3").find((h) => h.textContent === "Produce")?.parentElement;
    const foods = [...(produce?.querySelectorAll("[data-testid=sale-row]") ?? [])].map((r) => r.getAttribute("aria-label")?.split(",")[0]);
    expect(foods).toEqual(["Bell peppers", "Mushrooms"]);
  });

  it("never sounds like a guarantee", async () => {
    await render();
    await openRow("Chicken thighs");
    expect(document.body.textContent).not.toMatch(/safe|nut-free|free of|no allergens/i);
  });
});
