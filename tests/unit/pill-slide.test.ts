import { describe, expect, it } from "vitest";
import { pillSlot, railSlot } from "@/lib/motion/pill";

describe("pillSlot (the sliding pill under equal-width tabs)", () => {
  it("is one share of the track, moved along by whole widths", () => {
    expect(pillSlot(0, 4)).toEqual({ width: "calc((100% - 0.5rem) / 4)", transform: "translateX(0%)" });
    expect(pillSlot(2, 4)).toEqual({ width: "calc((100% - 0.5rem) / 4)", transform: "translateX(200%)" });
  });
  it("hides when nothing is chosen (a screen of its own, or no value yet)", () => {
    expect(pillSlot(-1, 3)).toMatchObject({ opacity: 0 });
  });
});

describe("railSlot (the sliding pill down the side menu)", () => {
  it("moves down one 44px row and its 8px gap per step", () => {
    expect(railSlot(0)).toEqual({ transform: "translateY(calc(0 * 3.25rem))" });
    expect(railSlot(3)).toEqual({ transform: "translateY(calc(3 * 3.25rem))" });
  });
  it("hides when no row is chosen", () => {
    expect(railSlot(-1)).toMatchObject({ opacity: 0 });
  });
});

import { slideFrames } from "@/lib/motion/flip";

describe("slideFrames (a moved tile's glide)", () => {
  it("is a plain slide with no lift", () => {
    expect(slideFrames(10, -20, 0)).toEqual([{ transform: "translate(10px, -20px)" }, { transform: "none" }]);
  });
  it("with a lift, picks the tile up early in the move, above its neighbours, and sets it down", () => {
    const f = slideFrames(100, 0, 0.04);
    expect(f[0]).toMatchObject({ transform: "translate(100px, 0px) scale(1)", zIndex: 2 });
    expect(f[1]).toMatchObject({ offset: 0.35, transform: "translate(65px, 0px) scale(1.04)", zIndex: 2 });
    expect(f[2]).toMatchObject({ transform: "translate(0px, 0px) scale(1)", zIndex: 2 });
  });
});
