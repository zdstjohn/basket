import { describe, expect, it } from "vitest";
import { lies, pushes } from "@/lib/motion/page-card";
import { nameSize } from "@/lib/week/cover";

const xy = (t: string) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(t)!.slice(1).map(Number);

describe("a window on the screen", () => {
  const box = { x: 100, y: 200, w: 50, h: 60 };
  const [outer, inner, back] = Object.values(pushes(box, 400, 800)).map(xy);
  it("has its left and top edges from the first box, its right and bottom from the second", () => {
    expect(outer).toEqual([100, 200]);
    expect([400 + outer[0] + inner[0], 800 + outer[1] + inner[1]]).toEqual([150, 260]);
  });
  it("leaves what is in it where it was", () => {
    expect([outer[0] + inner[0] + back[0], outer[1] + inner[1] + back[1]]).toEqual([0, 0]);
  });
});

describe("a picture in a frame", () => {
  it("fills it from the middle, whichever way it is longer", () => {
    expect(lies({ w: 400, h: 200 }, { x: 10, y: 20, w: 100, h: 100 })).toEqual({ x: -40, y: 20, scale: 0.5 });
    expect(lies({ w: 200, h: 400 }, { x: 10, y: 20, w: 100, h: 100 })).toEqual({ x: 10, y: -30, scale: 0.5 });
  });
  it("still fills it halfway between two frames, so no edge is ever bare", () => {
    const p = { w: 640, h: 480 };
    const [a, b] = [{ x: 0, y: 0, w: 412, h: 285 }, { x: 180, y: 420, w: 48, h: 51 }];
    const [p1, p2] = [lies(p, a), lies(p, b)];
    for (const t of [0.1, 0.5, 0.9]) {
      const mix = (m: number, n: number) => m + (n - m) * t;
      const [x, s] = [mix(p1.x, p2.x), mix(p1.scale, p2.scale)];
      expect(x).toBeLessThanOrEqual(mix(a.x, b.x) + 0.01);
      expect(x + p.w * s).toBeGreaterThanOrEqual(mix(a.x + a.w, b.x + b.w) - 0.01);
      expect(mix(p1.y, p2.y) + p.h * s).toBeGreaterThanOrEqual(mix(a.y + a.h, b.y + b.h) - 0.01);
    }
  });
});

it("a long dish name is set smaller", () => {
  expect(["Falafel pitas", "One-pot creamy tomato pasta bake", "Bacon Mango Fried Rice (easy, one-pan meal)"].map(nameSize)).toEqual(["text-tonight", "text-question", "text-masthead"]);
});
