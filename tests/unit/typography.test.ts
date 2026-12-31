import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Qty } from "@/components/ui/Qty";
import { amountsFor, curly, quantityParts, servingsText } from "@/lib/text/typography";
import { toQuantity } from "@/lib/domain/units";
import type { Quantity } from "@/lib/domain/types";

const q = (amount: number, unit: string): Quantity => {
  const r = toQuantity(amount, unit);
  if (!r) throw new Error(`bad unit ${unit}`);
  return r;
};

describe("curly", () => {
  it("curls apostrophes and quotes", () => {
    expect(curly(`Who's eating`)).toBe("Who’s eating");
    expect(curly(`"Mom's pick"`)).toBe("“Mom’s pick”");
  });
  it("uses an en dash in number ranges and one ellipsis character", () => {
    expect(curly("3-4 servings")).toBe("3–4 servings");
    expect(curly("Loading...")).toBe("Loading…");
  });
  it("leaves hyphenated words alone", () => {
    expect(curly("well-done steak")).toBe("well-done steak");
  });
});

describe("quantityParts", () => {
  it("never reads as zero of a unit", () => {
    expect(quantityParts(q(0, "tsp")).lead).not.toBe("0");
    expect(quantityParts(q(0.01, "tsp")).lead).not.toBe("0");
  });
  it("snaps simple fractions", () => {
    expect(quantityParts(q(1.5, "cup"))).toEqual({ lead: "1½", built: null, rest: " cups" });
    expect(quantityParts(q(0.5, "cup"))).toEqual({ lead: "½", built: null, rest: " cup" });
    expect(quantityParts(q(1 / 3, "cup")).lead).toBe("⅓");
    expect(quantityParts(q(2 / 3, "cup")).lead).toBe("⅔");
    expect(quantityParts(q(0.75, "tsp")).lead).toBe("¾");
    expect(quantityParts(q(0.25, "tsp")).lead).toBe("¼");
  });
  it("builds an odd eighth", () => {
    expect(quantityParts(q(2.125, "lb"))).toEqual({ lead: "2 ", built: "1/8", rest: " lb" });
    expect(quantityParts(q(0.375, "lb")).built).toBe(null); // 6 oz, whole number
  });
  it("leaves anything it cannot snap as formatQuantity writes it", () => {
    expect(quantityParts(q(11.2, "oz"))).toEqual({ lead: "11.2", built: null, rest: " oz" });
  });
  it("a bare count is its whole text", () => {
    expect(quantityParts({ amount: 12, kind: "count", base: "each" })).toEqual({ lead: "12", built: null, rest: "" });
    expect(renderToStaticMarkup(createElement(Qty, { q: { amount: 12, kind: "count", base: "each" } }))).toBe("12");
  });
  it("the unit is singular when the amount is 1 or less", () => {
    expect(quantityParts(q(1, "cup")).rest).toBe(" cup");
    expect(quantityParts(q(2, "cup")).rest).toBe(" cups");
    expect(quantityParts({ amount: 1, kind: "count", base: "each", countUnit: "can" }).rest).toBe(" can");
    expect(quantityParts({ amount: 2, kind: "count", base: "each", countUnit: "can" }).rest).toBe(" cans");
  });
  it("snaps from the unrounded amount", () => {
    // 1.49 cups would print "1.5 cups" via num(); the unrounded value is not within 0.02 of a half... 1.49 is.
    expect(quantityParts(q(1.49, "cup")).lead).toBe("1½");
    expect(quantityParts(q(1.44, "cup")).lead).toBe("1.4");
  });
});

describe("Qty", () => {
  it("wraps only the built fraction in .bk-qty", () => {
    const html = renderToStaticMarkup(createElement(Qty, { q: q(2.125, "lb") }));
    expect(html).toBe('2 <span class="bk-qty">1/8</span> lb');
  });
  it("renders a snapped fraction as plain text", () => {
    expect(renderToStaticMarkup(createElement(Qty, { q: q(1.5, "cup") }))).toBe("1½ cups");
  });
});

describe("servingsText", () => {
  it("pluralizes servings", () => {
    expect(servingsText(1)).toBe("1 serving");
    expect(servingsText(3.8)).toBe("3.8 servings");
    expect(servingsText(0)).toBe("0 servings");
    expect(servingsText(4)).toBe("4 servings");
    expect(servingsText(1.04)).toBe("1 serving");
    expect(servingsText(2)).toBe("2 servings");
  });
});

describe("quantityParts and <Qty> never make a plural unit plural twice", () => {
  const count = (amount: number, countUnit: string): Quantity => ({ amount, kind: "count", base: "each", countUnit });
  const parts = (x: Quantity) => {
    const p = quantityParts(x);
    return `${p.lead}${p.built ?? ""}${p.rest}`;
  };
  it.each([
    [4, "servings", "4 servings"], [1, "servings", "1 serving"], [1, "serving", "1 serving"], [4, "serving", "4 servings"],
    [3, "cups", "3 cups"], [1, "cups", "1 cup"], [3, "slices", "3 slices"], [1, "slices", "1 slice"],
    [3, "cloves", "3 cloves"], [1, "cloves", "1 clove"], [2, "bunch", "2 bunches"], [1, "bunch", "1 bunch"],
  ])("%s %s reads %s", (amount, unit, shown) => {
    expect(parts(count(amount, unit))).toBe(shown);
    expect(renderToStaticMarkup(createElement(Qty, { q: count(amount, unit) }))).toBe(shown);
  });
  it("holds for the units the app knows (cups, cloves, slices) as they arrive from a recipe line", () => {
    for (const [unit, shown] of [["servings", "4 servings"], ["cups", "4 cups"], ["slices", "4 slices"], ["cloves", "4 cloves"]] as const) {
      expect(renderToStaticMarkup(createElement(Qty, { q: toQuantity(4, unit) ?? count(4, unit) }))).toBe(shown);
    }
  });
});

describe("amountsFor", () => {
  it("speaks of the family, and of servings when a night was changed or one person eats", () => {
    expect(amountsFor(5, 3.8)).toBe("For your family of five");
    expect(amountsFor(5, 7.6, false)).toBe("Scaled to 7.6 servings");
    expect(amountsFor(1, 1)).toBe("Scaled to 1 serving");
  });
});
