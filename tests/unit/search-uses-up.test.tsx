// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  searchRecipes.mockResolvedValue({ options: [option(ingredients)], source: "sites", fellBack: false, toppedUp: false });
  await act(async () =>
    root.render(
      <SearchTab
        query="stew" onQuery={() => {}} source="sites" onSource={() => {}} hideResults={false} week={null} people={[]}
        made={new Map()} useUp={useUp} onNeedWeek={() => {}} picking={false} onPick={() => {}} onSearchStart={() => {}}
        onDishPhoto={() => {}}
      />,
    ),
  );
  const submit = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Search")!;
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
