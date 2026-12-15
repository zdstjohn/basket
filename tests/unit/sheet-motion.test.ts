import { describe, expect, it } from "vitest";
import { sheetEnter, sheetExit, WIDE_SHEET_QUERY } from "@/lib/motion/sheet-motion";

describe("sheet motion", () => {
  it("a phone keeps today's slide up and down", () => {
    expect(sheetEnter(false, false)).toEqual([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }]);
    expect(sheetExit(false, false, { y: 12, height: 500, opacity: 1 })).toEqual([{ transform: "translateY(12px)" }, { transform: "translateY(500px)" }]);
  });
  it("reduced motion fades in place, at any width", () => {
    for (const wide of [false, true]) {
      expect(sheetEnter(wide, true)).toEqual([{ opacity: 0 }, { opacity: 1 }]);
      expect(sheetExit(wide, true, { y: 0, height: 500, opacity: 1 })).toEqual([
        { opacity: 1, transform: "translateY(0px)" },
        { opacity: 0, transform: "translateY(0px)" },
      ]);
    }
  });
  it("a bigger screen fades and settles a centred dialog, never slides it", () => {
    expect(sheetEnter(true, false)).toEqual([{ opacity: 0, transform: "scale(0.98)" }, { opacity: 1, transform: "scale(1)" }]);
    expect(sheetExit(true, false, { y: 0, height: 500, opacity: 1 })).toEqual([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.98)" }]);
  });
  it("bigger means 768 px and up", () => expect(WIDE_SHEET_QUERY).toBe("(min-width: 768px)"));
});
