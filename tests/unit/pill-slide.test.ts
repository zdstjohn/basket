import { describe, expect, it } from "vitest";
import { pillSlot } from "@/lib/motion/pill";

describe("pillSlot (the sliding pill under equal-width tabs)", () => {
  it("is one share of the track, moved along by whole widths", () => {
    expect(pillSlot(0, 4)).toEqual({ width: "calc((100% - 0.5rem) / 4)", transform: "translateX(0%)" });
    expect(pillSlot(2, 4)).toEqual({ width: "calc((100% - 0.5rem) / 4)", transform: "translateX(200%)" });
  });
  it("hides when nothing is chosen (a screen of its own, or no value yet)", () => {
    expect(pillSlot(-1, 3)).toMatchObject({ opacity: 0 });
  });
});
