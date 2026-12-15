import { describe, expect, it } from "vitest";
import { boardOrder } from "@/lib/week/board-order";
import type { Day } from "@/lib/domain/weeks";

const WEEK: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

describe("boardOrder", () => {
  it("phone: tonight first (full width when it has no hero), then the rest in week order", () => {
    expect(boardOrder(WEEK, "wed", null, false)).toEqual({ hero: null, cells: ["wed", "sun", "mon", "tue", "thu", "fri", "sat"], fullWidth: "wed" });
  });
  it("phone: a hero takes tonight out of the board", () => {
    expect(boardOrder(WEEK, "wed", "wed", false)).toEqual({ hero: "wed", cells: ["sun", "mon", "tue", "thu", "fri", "sat"], fullWidth: null });
  });
  it("laptop: the whole week in calendar order, no hero, nothing full width", () => {
    expect(boardOrder(WEEK, "wed", "wed", true)).toEqual({ hero: null, cells: WEEK, fullWidth: null });
    expect(boardOrder(WEEK, null, null, true)).toEqual({ hero: null, cells: WEEK, fullWidth: null });
  });
  it("a week that starts on Monday keeps its own order", () => {
    const mon: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    expect(boardOrder(mon, "sun", null, true).cells).toEqual(mon);
  });
});
