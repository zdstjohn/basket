// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sale } from "@/lib/domain/sales";
import type { Person } from "@/lib/domain/types";
import type { RecipeOption } from "@/lib/recipes/search/provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { searchRecipes } = vi.hoisted(() => ({ searchRecipes: vi.fn() }));
vi.mock("@/components/add-meal/api", async (orig) => ({
  ...(await orig<typeof import("@/components/add-meal/api")>()),
  searchRecipes: (...a: unknown[]) => searchRecipes(...a),
}));

import { SearchTab } from "@/components/add-meal/SearchTab";

const option = (ingredients: string[]): RecipeOption => ({
  source: "sites", url: "https://example.test/stew", site: "example.test", title: "Garden stew", image: "",
  rating: null, ratingCount: null, likes: null, totalMinutes: null, servings: 4, ingredients, structured: null, steps: [],
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  searchRecipes.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function search(useUp: string[], ingredients: string[]) {
  searchRecipes.mockResolvedValue({ options: [option(ingredients)] });
  await act(async () =>
    root.render(
      <SearchTab
        query="stew" onQuery={() => {}} hideResults={false} week={null} people={[]}
        made={new Map()} useUp={useUp} onNeedWeek={() => {}} picking={false} onPick={() => {}} onSearchStart={() => {}}
        onDishPhoto={() => {}}
      />,
    ),
  );
  const submit = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Search recipes")!;
  await act(async () => submit.click());
  return host.querySelector<HTMLElement>("[data-testid=result-card]")!;
}

describe("search card: Uses up line", () => {
  it("names three foods, then …, on the card and in its label", async () => {
    const foods = ["zucchini", "brie", "spinach", "kale", "leeks"];
    const card = await search(foods, foods.map((f) => `1 cup ${f}`));
    expect(card.querySelector("[data-testid=result-uses-up]")?.textContent).toBe("Uses up: zucchini, brie, spinach…");
    expect(card.getAttribute("aria-label")).toContain(", Uses up: zucchini, brie, spinach…");
    expect(card.getAttribute("aria-label")).not.toContain("kale");
  });

  it("names up to three in full", async () => {
    const card = await search(["zucchini", "brie"], ["2 zucchini", "4 oz brie"]);
    expect(card.querySelector("[data-testid=result-uses-up]")?.textContent).toBe("Uses up: zucchini, brie");
    expect(card.getAttribute("aria-label")).toContain(", Uses up: zucchini, brie");
  });
});

describe("search card: On sale line", () => {
  const sale = (food: string, offCents: number, extra: Partial<Sale> = {}): Sale => ({
    food,
    row: { food, upc: `u-${food}`, name: food, sizeText: "", size: null, soldBy: "UNIT", regularCents: 400, promoCents: 400 - offCents, seenOn: "2026-11-25", history: [400, 400, 400, 400] },
    saleCents: 400 - offCents, usualCents: 400, offCents, thin: false, weeks: 4, kindMiss: false, ...extra,
  });

  async function searchWith(sales: Sale[], ingredients: string[], people: Person[] = []) {
    searchRecipes.mockResolvedValue({ options: [option(ingredients)] });
    await act(async () =>
      root.render(
        <SearchTab
          query="stew" onQuery={() => {}} hideResults={false} week={null} people={people}
          made={new Map()} useUp={[]} sales={sales} onNeedWeek={() => {}} picking={false} onPick={() => {}}
          onSearchStart={() => {}} onDishPhoto={() => {}}
        />,
      ),
    );
    const submit = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Search recipes")!;
    await act(async () => submit.click());
    return host.querySelector<HTMLElement>("[data-testid=result-card]")!;
  }

  it("names the headline sale foods the recipe uses, in sale colour, on the card and in its label", async () => {
    const card = await searchWith([sale("chicken thighs", 100)], ["2 lb chicken thighs", "1 onion"]);
    const line = card.querySelector("[data-testid=result-on-sale]");
    expect(line?.textContent).toBe("On sale: chicken thighs");
    expect(line?.querySelector("strong")?.className).toContain("text-sale");
    expect(card.getAttribute("aria-label")).toContain(", On sale: chicken thighs");
    expect(card.textContent).not.toMatch(/\$/);
  });

  it("never names a pantry basic, a sale under 50¢ off, or another kind", async () => {
    const card = await searchWith(
      [sale("salt", 100), sale("onions", 40), sale("chicken thighs", 100, { kindMiss: true })],
      ["1 tsp salt", "1 onion", "2 lb chicken thighs"],
    );
    expect(card.querySelector("[data-testid=result-on-sale]")).toBeNull();
    expect(card.getAttribute("aria-label")).not.toContain("On sale");
  });

  it("shows on an allergen card too", async () => {
    const daughter: Person = { id: "d", name: "Daughter", age: 6, diet: "none", appetite: 0.6, dislikes: [], allergies: ["peanuts"] };
    const card = await searchWith([sale("chicken thighs", 100)], ["2 lb chicken thighs", "1/2 cup peanuts"], [daughter]);
    expect(card.querySelector("[data-testid=result-flag][data-kind=allergy]")).not.toBeNull();
    expect(card.querySelector("[data-testid=result-on-sale]")?.textContent).toBe("On sale: chicken thighs");
  });
});

describe("the search box on a slow start", () => {
  it("searches the words on screen even when the page has not caught up with them", async () => {
    searchRecipes.mockResolvedValue({ options: [] });
    const onQuery = vi.fn();
    await act(async () =>
      root.render(
        <SearchTab
          query="" onQuery={onQuery} hideResults={false} week={null} people={[]}
          made={new Map()} useUp={[]} onNeedWeek={() => {}} picking={false} onPick={() => {}} onSearchStart={() => {}}
          onDishPhoto={() => {}}
        />,
      ),
    );
    const box = host.querySelector<HTMLInputElement>("#meal")!;
    // Straight on the element, with no event: React still holds "".
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "tacos");
    const submit = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Search recipes")!;
    expect(submit.disabled).toBe(false);
    await act(async () => submit.click());
    expect(onQuery).toHaveBeenCalledWith("tacos");
    expect(searchRecipes).toHaveBeenCalledWith("tacos");
  });
});
