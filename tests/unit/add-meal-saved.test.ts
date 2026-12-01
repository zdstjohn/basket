import { describe, expect, it } from "vitest";
import { blankDraft, matchedWords, parseSavedAddMeal, startQuery, typedServings } from "@/lib/add-meal-saved";
import { RecipeDraftSchema } from "@/lib/ai/schemas";
import { familyOfFive } from "@/lib/fixtures/household";
import { failureForStatus, loginUrl, messageFor, ApiFailure } from "@/components/add-meal/api";

const draft = {
  name: "Chicken tacos",
  baseServings: 4,
  ingredients: [{ canonical: "corn tortillas", amount: 12, unit: "each", role: "bakery" }],
  vegSwap: null,
  sourceUrl: null,
  photo: null,
};
const ok = { tab: "search", query: "tacos", paste: "", draft, saveFavorite: true };

describe("parseSavedAddMeal", () => {
  it("accepts a good saved state, with or without a draft", () => {
    expect(parseSavedAddMeal(ok)?.draft?.name).toBe("Chicken tacos");
    expect(parseSavedAddMeal({ ...ok, draft: null })?.draft).toBeNull();
  });
  it("reads a draft stored before meals had facts, with the facts empty", () => {
    expect(parseSavedAddMeal(ok)?.draft).toMatchObject({
      steps: null, totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null,
    });
    const withSteps = { ...draft, steps: ["Warm the tortillas."], totalMinutes: 30, method: "stovetop" };
    expect(parseSavedAddMeal({ ...ok, draft: withSteps })?.draft?.steps).toEqual(["Warm the tortillas."]);
  });
  it("drops malformed values instead of crashing", () => {
    for (const bad of [
      null, 5, "x", [], {},
      { ...ok, tab: "nope" },
      { ...ok, query: 3 },
      { ...ok, saveFavorite: "yes" },
      { ...ok, draft: { name: "x" } },
      { ...ok, draft: { ...draft, ingredients: "none" } },
      { ...ok, draft: { ...draft, sourceUrl: "javascript:alert(1)" } },
    ]) {
      expect(parseSavedAddMeal(bad)).toBeNull();
    }
  });
});

describe("a meal typed by hand", () => {
  it("starts from its name alone", () => {
    const d = blankDraft("  Tacos ", 4.2);
    expect(d.name).toBe("Tacos");
    expect(d.ingredients).toEqual([]);
    expect(d.steps).toBeNull();
    expect(d).toMatchObject({
      baseServings: 4.2, vegSwap: null, sourceUrl: null, photo: null, personChanges: [],
      totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null,
    });
  });
  it("refuses an empty name and cuts a long one", () => {
    expect(() => blankDraft("   ", 4)).toThrow();
    expect(blankDraft("x".repeat(200), 4).name).toHaveLength(120);
  });
  it("starts at the household's own servings, so typed amounts are not scaled", () => {
    expect(blankDraft("Tacos", 3.9).baseServings).toBe(3.9);
    expect(blankDraft("Tacos", 0.5).baseServings).toBe(1);
    expect(blankDraft("Tacos", 40).baseServings).toBe(24);
    expect(blankDraft("Tacos", 0).baseServings).toBe(4);
    expect(blankDraft("Tacos", NaN).baseServings).toBe(4);
    expect(blankDraft("Tacos").baseServings).toBe(4);
    expect(typedServings(undefined)).toBe(4);
  });
  it("keeps whether a typed meal still waits for the household's servings, only beside a draft", () => {
    const saved = { tab: "paste", query: "", paste: "", saveFavorite: true, draft: blankDraft("Tacos") };
    expect(parseSavedAddMeal({ ...saved, servingsPending: true })?.servingsPending).toBe(true);
    expect(parseSavedAddMeal(saved)?.servingsPending).toBe(false);
    expect(parseSavedAddMeal({ ...saved, servingsPending: "yes" })?.servingsPending).toBe(false);
    expect(parseSavedAddMeal({ ...saved, draft: null, servingsPending: true })?.servingsPending).toBe(false);
  });
  it("survives a reload with no ingredients yet, though the API still needs one", () => {
    const saved = { tab: "paste", query: "", paste: "", saveFavorite: true, draft: blankDraft("Tacos", 3.9) };
    expect(parseSavedAddMeal(saved)?.draft?.name).toBe("Tacos");
    expect(parseSavedAddMeal(saved)?.draft?.ingredients).toEqual([]);
    expect(RecipeDraftSchema.safeParse(blankDraft("Tacos", 3.9)).success).toBe(false);
  });
});

describe("the matched food words kept beside a draft", () => {
  it("keeps only the words that matched, never the recipe's lines", () => {
    const people = familyOfFive.map((p) => (p.id === "son" ? { ...p, allergies: ["tree nuts"] } : p));
    const lines = ["1 cup sliced almonds", "2 cups quinoa", "olive oil"];
    expect(matchedWords(lines, people)).toEqual(["almonds"]);
    expect(matchedWords(lines, familyOfFive)).toEqual([]);
  });
  it("reads them back, drops anything that is not a short word, and defaults to none", () => {
    expect(parseSavedAddMeal({ ...ok, matched: ["almonds"] })?.matched).toEqual(["almonds"]);
    expect(parseSavedAddMeal({ ...ok, matched: ["almonds", 4, "x".repeat(200)] })?.matched).toEqual(["almonds"]);
    expect(parseSavedAddMeal({ ...ok, matched: "almonds" })?.matched).toEqual([]);
    expect(parseSavedAddMeal(ok)?.matched).toEqual([]);
  });
});

describe("api failures", () => {
  it("maps statuses", () => {
    expect(failureForStatus(401)).toBe("unauthorized");
    expect(failureForStatus(402)).toBe("cap");
    expect(failureForStatus(429)).toBe("source_limit");
    expect(failureForStatus(422)).toBe("unreadable");
    expect(failureForStatus(500)).toBe("other");
  });
  it("builds a login link that comes back to the page", () => {
    expect(loginUrl("/week/add?day=thu&slot=dinner")).toBe("/login?next=%2Fweek%2Fadd%3Fday%3Dthu%26slot%3Ddinner");
  });
  it("words an unreadable pasted link", () => {
    expect(messageFor(new ApiFailure("unreadable"), true)).toBe(
      "We couldn’t read that page. Try pasting the recipe text instead.",
    );
  });
});

describe('spend guard messages', () => {
  it('slow says wait a minute; busy says try again in an hour', () => {
    expect(messageFor(new ApiFailure("slow"))).toBe("Too many tries just now. Wait a minute and try again.");
    expect(messageFor(new ApiFailure("busy"))).toBe("Lots of people are searching right now. Try again in an hour.");
  });
});

describe("startQuery", () => {
  it("keeps a query of 1 to 80 characters", () => {
    expect(startQuery("zucchini brie")).toBe("zucchini brie");
    expect(startQuery("x".repeat(80))).toBe("x".repeat(80));
  });
  it("drops anything else", () => {
    expect(startQuery(["a"])).toBeUndefined();
    expect(startQuery("")).toBeUndefined();
    expect(startQuery("   ")).toBeUndefined();
    expect(startQuery("x".repeat(81))).toBeUndefined();
    expect(startQuery(undefined)).toBeUndefined();
  });
});
