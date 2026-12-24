import { describe, expect, it } from "vitest";
import { isNextWeek, nextWeekStart, parsePick, sayWeek, thisWeekStart, weekStartOf, withWeek } from "@/lib/week/pick";

const home = { week_start: "sun", time_zone: "America/Los_Angeles" };
const thursday = new Date("2026-12-24T18:00:00Z");
// Saturday 11:30 PM and Sunday 12:30 AM in Los Angeles.
const saturdayNight = new Date("2026-12-27T07:30:00Z");
const sundayMorning = new Date("2026-12-27T08:30:00Z");

describe("the picked week", () => {
  it("reads only real dates", () => {
    expect(parsePick("2026-12-27")).toBe("2026-12-27");
    for (const bad of [null, undefined, "", "next", "2026-13-01", "2026-02-30", "2026-12-27x", ["2026-12-27"]]) {
      expect(parsePick(bad)).toBeNull();
    }
  });

  it("knows this week and next week in the household's own time", () => {
    expect(thisWeekStart(home, thursday)).toBe("2026-12-20");
    expect(nextWeekStart(home, thursday)).toBe("2026-12-27");
    expect(thisWeekStart({ week_start: "mon", time_zone: "America/Los_Angeles" }, thursday)).toBe("2026-12-21");
  });

  it("shows next week only for exactly next week's first date", () => {
    expect(weekStartOf("2026-12-27", home, thursday)).toBe("2026-12-27");
    expect(weekStartOf(null, home, thursday)).toBe("2026-12-20");
    for (const other of ["2026-12-13", "2026-12-28", "2027-01-03"]) expect(weekStartOf(other, home, thursday)).toBe("2026-12-20");
  });

  it("an address kept over the weekend shows the same dates, now as this week", () => {
    expect(weekStartOf("2026-12-27", home, saturdayNight)).toBe("2026-12-27");
    expect(isNextWeek("2026-12-27", home, saturdayNight)).toBe(true);
    expect(weekStartOf("2026-12-27", home, sundayMorning)).toBe("2026-12-27");
    expect(isNextWeek("2026-12-27", home, sundayMorning)).toBe(false);
  });

  it("adds the week to a link and keeps what the link already says", () => {
    expect(withWeek("/week", null)).toBe("/week");
    expect(withWeek("/week", "2026-12-27")).toBe("/week?week=2026-12-27");
    expect(withWeek("/week/add?day=thu&slot=dinner", "2026-12-27")).toBe("/week/add?day=thu&slot=dinner&week=2026-12-27");
    expect(withWeek("/list?week=2026-12-20", "2026-12-27")).toBe("/list?week=2026-12-27");
  });
});

describe("sayWeek", () => {
  it("leaves this week's sentences alone", () => expect(sayWeek("Copy last week’s dinners into this week.", false)).toBe("Copy last week’s dinners into this week."));
  it.each([
    ["Couldn’t load this week.", "Couldn’t load next week."],
    ["Copy last week’s dinners into this week’s open nights?", "Copy this week’s dinners into next week’s open nights?"],
    ["Last week", "This week"],
    ["8 lunchboxes this week, down from 10. Next week is back to normal.", "8 lunchboxes next week, down from 10. The week after is back to normal."],
    ["Every Tuesday, and this Thursday.", "Every Tuesday, and next Thursday."],
    ["This Thursday.", "Next Thursday."],
    ["Add this to the list", "Add this to the list"],
  ])("says %s about next week", (from, to) => expect(sayWeek(from, true)).toBe(to));
});
