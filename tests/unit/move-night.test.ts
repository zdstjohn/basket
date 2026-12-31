import { describe, expect, it } from "vitest";
import { moveChoices, type Night } from "@/lib/domain/leftovers";
import { moveSub } from "@/lib/week/leftover-copy";
import { dinnerLine, tonightParts, whoLine } from "@/lib/week/cover";
import type { Day } from "@/lib/domain/weeks";

const WEEK: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const night = (id: string, day: Day, over: Partial<Night> = {}): Night =>
  ({ id, day, slot: "dinner", meal_id: `m-${id}`, servings_override: null, leftover_of: null, ...over }) as Night;

describe("moveChoices", () => {
  it("offers the other nights from tonight on, and says what is on the taken ones", () => {
    const row = night("a", "fri");
    const rows = [row, night("b", "wed"), night("c", "sat", { leftover_of: "b", meal_id: "m-b" })];
    const out = moveChoices({ row, weekDays: WEEK, rows, busy: ["thu"], from: "tue" });
    expect(out.map((c) => [c.day, c.why])).toEqual([["tue", null], ["wed", "dinner"], ["thu", null], ["sat", "leftovers"]]);
    expect(out.map((c) => moveSub(c, "Chili"))).toEqual(["Open", "Chili is planned", "Open, a quick night", "Leftovers are planned"]);
  });

  it("keeps a doubled dinner before its own leftovers, and within the days they keep", () => {
    const row = night("a", "wed", { servings_override: 8 });
    const rows = [row, night("l", "fri", { leftover_of: "a", meal_id: "m-a", servings_override: 0 })];
    const why = Object.fromEntries(moveChoices({ row, weekDays: WEEK, rows, busy: [], from: null }).map((c) => [c.day, c.why]));
    expect(why).toEqual({ sun: "too_early", mon: null, tue: null, thu: null, fri: "leftovers", sat: "after_leftovers" });
  });
});

describe("the line under a dinner's name", () => {
  it("says the day, the time in words and who eats what", () => {
    expect(dinnerLine({ day: "Friday", minutes: 40, note: "Everyone vegetarian" })).toBe("Friday, 40 minutes, everyone vegetarian");
    expect(dinnerLine({ day: "Friday", minutes: null, note: "" })).toBe("Friday");
    expect(tonightParts({ minutes: 70, busy: true })).toEqual(["a quick night", "1 hour 10 minutes"]);
    expect(whoLine("Everyone vegetarian · Theo: tofu instead · with Rice")).toBe("Everyone vegetarian, Theo: tofu instead, with Rice");
    expect(whoLine("")).toBe("");
  });
});
