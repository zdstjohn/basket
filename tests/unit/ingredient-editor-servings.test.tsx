// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IngredientEditor } from "@/components/add-meal/IngredientEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe("IngredientEditor: what the amounts are written for", () => {
  it("a recipe's own serving count", () => {
    act(() => root.render(<IngredientEditor lines={[]} servings={4} onDone={() => {}} onCancel={() => {}} />));
    expect(host.textContent).toContain("As written in the recipe, for 4 servings");
  });
  it("a meal typed by hand before the household has loaded: for the family, with no number", () => {
    act(() => root.render(<IngredientEditor lines={[]} servings={null} onDone={() => {}} onCancel={() => {}} />));
    expect(host.textContent).toContain("As written for your family");
    expect(host.textContent).not.toMatch(/servings|in the recipe/);
  });
});
