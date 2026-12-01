// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IngredientEditor } from "@/components/add-meal/IngredientEditor";
import { draftAsMeal } from "@/components/add-meal/RecipePage";
import { filterFavorites } from "@/lib/db/queries/meals";
import type { MealRow } from "@/lib/db/rows";
import { guessRole } from "@/lib/domain/roles";
import { scaleMeal } from "@/lib/domain/scaling";
import type { IngredientLine, Meal, Role } from "@/lib/domain/types";
import { familyOfFive } from "@/lib/fixtures/household";
import { dayNote, mealTag, swapPeople } from "@/lib/week/note";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("guessRole: a typed food's type from its name, by plain word matching", () => {
  const table: [string, Role | null][] = [
    ["chicken thighs", "meat"],
    // N3: seasonings and fruit before a cut word never make it a vegetable; "soy" only frees processed soy meats.
    ["honey garlic ribs", "meat"],
    ["honey garlic wings", "meat"],
    ["garlic steak", "meat"],
    ["lemon herb wings", "meat"],
    ["peach ribs", "meat"],
    ["honey soy chicken", "meat"],
    ["soy chicken", "meat"],
    ["corn dog", "meat"],
    ["celery ribs", "produce"],
    ["cauliflower steak", "produce"],
    ["soy chorizo", "veg_protein"],
    ["Ground beef", "meat"],
    ["bacon", "meat"],
    ["pork shoulder", "meat"],
    ["italian sausages", "meat"],
    ["turkey", "meat"],
    ["chicken broth", "meat"],
    ["salmon fillets", "fish"],
    ["shrimp", "fish"],
    ["fish sauce", "fish"],
    ["vegan sausage", "veg_protein"],
    ["veggie burgers", "veg_protein"],
    ["tofu", "veg_protein"],
    ["black beans", "veg_protein"],
    ["chickpeas", "veg_protein"],
    ["cheddar", "dairy"],
    ["butter", "dairy"],
    ["eggs", "dairy"],
    ["eggplant", "produce"],
    ["yellow onion", "produce"],
    ["garlic", "produce"],
    ["peanut butter", "pantry"],
    ["coconut milk", "pantry"],
    ["flour", "pantry"],
    ["olive oil", "pantry"],
    ["vegetable broth", "pantry"],
    ["graham crackers", "pantry"],
    // Container and form words say nothing about what is inside: such names stay Other, never pantry or produce.
    ["bolognese sauce", "meat"],
    ["bone broth", "meat"],
    ["oyster sauce", null],
    ["canned chili", null],
    ["cobb salad", null],
    ["hot sauce", null],
    ["curry paste", null],
    ["a jar of pickles", null],
    ["chicken salad", "meat"],
    ["beef stock", "meat"],
    ["vegetable stock", "pantry"],
    ["soy sauce", "pantry"],
    ["burger", "meat"],
    ["hamburger", "meat"],
    ["turkey burgers", "meat"],
    ["hamburger buns", null],
    ["black bean burgers", "veg_protein"],
    // "style" after a meat word and "soy" right before one make it meat-free; anywhere else they don't.
    ["beef-style crumbles", "veg_protein"],
    ["soy chorizo", "veg_protein"],
    ["southern-style fried chicken", "meat"],
    ["soy-glazed chicken", "meat"],
    // A meat-free word counts only for the meat it describes, not one joined by "and" or "with".
    ["chicken and tofu", "meat"],
    ["veggie skewers with chicken", "meat"],
    ["plant-based chicken", "veg_protein"],
    ["vegan fish sauce", "veg_protein"],
    // A produce word right before a cut word wins; a cut on its own is meat.
    ["celery ribs", "produce"],
    ["cauliflower steak", "produce"],
    ["buffalo cauliflower wings", "produce"],
    ["steak and potatoes", "meat"],
    ["beef short ribs", "meat"],
    ["something odd", null],
    ["", null],
  ];
  for (const [name, role] of table) {
    it(`${JSON.stringify(name)} → ${role}`, () => {
      expect(guessRole(name)).toBe(role);
    });
  }
});

// React keeps its own copy of a field's value: set it through the element's prototype, then announce it.
function typeInto(el: HTMLInputElement, text: string): void {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function pick(el: HTMLSelectElement, value: string): void {
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  act(() => {
    set?.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const byLabel = <T extends HTMLElement>(host: HTMLElement, label: string, n = 0): T => {
  const labels = [...host.querySelectorAll("label")].filter((l) => l.textContent === label);
  return host.querySelector(`#${CSS.escape(labels[n].htmlFor)}`) as T;
};
const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

describe("IngredientEditor: an untouched Type follows the name", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function render(lines: IngredientLine[] = []): { done: IngredientLine[][] } {
    const done: IngredientLine[][] = [];
    act(() =>
      root.render(<IngredientEditor lines={lines} servings={null} onDone={(l) => done.push(l)} onCancel={() => {}} />),
    );
    return { done };
  }

  it('"chicken thighs" typed on a new row is Meat, and Done saves it as meat', () => {
    const { done } = render();
    typeInto(byLabel(host, "Name"), "chicken thighs");
    expect(byLabel<HTMLSelectElement>(host, "Type").value).toBe("meat");
    act(() => button(host, "Done").click());
    expect(done[0][0].role).toBe("meat");
  });

  it("a row added with + Add ingredient guesses too", () => {
    const { done } = render([{ canonical: "corn tortillas", amount: 12, unit: "each", role: "bakery" }]);
    act(() => button(host, "+ Add ingredient").click());
    typeInto(byLabel(host, "Name", 1), "salmon");
    act(() => button(host, "Done").click());
    expect(done[0].map((l) => l.role)).toEqual(["bakery", "fish"]);
  });

  it("the guess stays editable, and once Type is picked by hand the name no longer changes it", () => {
    const { done } = render();
    typeInto(byLabel(host, "Name"), "chicken");
    pick(byLabel<HTMLSelectElement>(host, "Type"), "veg_protein");
    typeInto(byLabel(host, "Name"), "chicken pieces");
    expect(byLabel<HTMLSelectElement>(host, "Type").value).toBe("veg_protein");
    act(() => button(host, "Done").click());
    expect(done[0][0].role).toBe("veg_protein");
  });

  it("a line that came with a type keeps it when the new name guesses nothing", () => {
    const { done } = render([{ canonical: "dumplings", amount: 2, unit: "bag", role: "frozen" }]);
    typeInto(byLabel(host, "Name"), "potstickers");
    act(() => button(host, "Done").click());
    expect(done[0][0].role).toBe("frozen");
  });

  it("the vegetarian eater gets the cut/swap prompt for the typed meat meal, as for any meat meal", () => {
    const { done } = render();
    typeInto(byLabel(host, "Name"), "chicken thighs");
    act(() => button(host, "Done").click());
    const meal = draftAsMeal({ name: "Chicken and rice", baseServings: 4, ingredients: done[0], vegSwap: null, sourceUrl: null, photo: null } as never);
    expect(swapPeople(meal, familyOfFive).map((p) => p.name)).toEqual(["Mom"]);
    expect(dayNote(meal, familyOfFive, null)).toBe("Mom: no swap yet");
    expect(mealTag(meal, null)).toBeNull();
    // Mom's share of the chicken is cut.
    const chicken = scaleMeal(meal, familyOfFive).find((l) => l.canonical === "chicken thighs");
    const all = scaleMeal({ ...meal, ingredients: [{ ...done[0][0], role: "produce" }] }, familyOfFive)[0];
    expect(chicken!.qty.amount).toBeLessThan(all.qty.amount);
  });
});

describe('a meal typed by hand with a line still "Other" is never tagged Vegetarian', () => {
  const typed: Meal = {
    id: "m1",
    name: "Grandma's stew",
    baseServings: 4,
    ingredients: [
      { canonical: "carrots", amount: 2, unit: "each", role: "produce" },
      { canonical: "mystery cut", amount: 1, unit: "lb", role: "other" },
    ],
    vegSwap: null,
    everyoneVegetarian: false,
    isFavorite: true,
  };

  it("no link and an Other line: no tag", () => {
    expect(mealTag(typed, null)).toBeNull();
    expect(mealTag(typed)).toBeNull();
  });
  it("with a source link the recipe page typed the lines: Vegetarian as before", () => {
    expect(mealTag(typed, "https://example.com/stew")).toBe("vegetarian");
  });
  it("the week's line never says Everyone vegetarian for it, but does with a link", () => {
    expect(dayNote(typed, familyOfFive, null, null)).toBe("");
    expect(dayNote(typed, familyOfFive, 5.8, null)).toBe("+2 for leftovers");
    expect(dayNote(typed, familyOfFive, null)).toBe("");
    expect(dayNote(typed, familyOfFive, null, "https://example.com/stew")).toBe("Everyone vegetarian");
    expect(dayNote({ ...typed, ingredients: [typed.ingredients[0]] }, familyOfFive, null, null)).toBe("Everyone vegetarian");
  });
  it("no link and no Other line: Vegetarian as before", () => {
    expect(mealTag({ ...typed, ingredients: [typed.ingredients[0]] }, null)).toBe("vegetarian");
  });

  const row = (over: Partial<MealRow>): MealRow =>
    ({
      id: "m1",
      household_id: "h",
      name: typed.name,
      base_servings: 4,
      ingredients: typed.ingredients,
      veg_swap: null,
      everyone_vegetarian: false,
      is_favorite: true,
      source_url: null,
      person_changes: [],
      times_planned: 0,
      ...over,
    }) as unknown as MealRow;

  it("the Vegetarian chip leaves it out without a link, keeps it with one", () => {
    const rows = [row({ id: "typed" }), row({ id: "linked", source_url: "https://example.com/stew" })];
    expect(filterFavorites(rows, { filter: "vegetarian" }).map((r) => r.id)).toEqual(["linked"]);
  });
});
