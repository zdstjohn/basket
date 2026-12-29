// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { flickAt, pagesFor } from "@/lib/motion/leaf";
import { hopFrames, riseAll, tabFor, turnWords, writeAll } from "@/lib/motion/moves";
import { arrive, leave, totalLeft, turnAt, turning } from "@/lib/motion/week-turn";
import { writeList } from "@/lib/motion/list-write";

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const at = (frame: Keyframe) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(String(frame.transform))!.slice(1).map(Number);

describe("a hop", () => {
  const from = { x: 20, y: 300, w: 60, h: 60 };
  const to = { x: 200, y: 800, w: 24, h: 24 };
  const frames = hopFrames(from, to);
  it("starts where the photo is, at its own size", () => {
    expect(at(frames[0])).toEqual([20, 300, 1]);
  });
  it("ends with its middle on the middle of the tab, about the size of its icon", () => {
    const [x, y, s] = at(frames[frames.length - 1]);
    expect([x + 30, y + 30]).toEqual([212, 812]);
    expect(s * 60).toBeCloseTo(20, 0);
  });
  it("leaves upward before it falls, and moves nothing but its transform", () => {
    expect(Math.min(...frames.map((f) => at(f)[1]))).toBeLessThan(300);
    for (const f of frames) expect(Object.keys(f).sort()).toEqual(["offset", "transform"]);
  });
});

describe("leafing through the family's dinners", () => {
  it("slows down as it goes", () => {
    const gaps = [1, 2, 3].map((i) => flickAt(i) - flickAt(i - 1));
    expect(flickAt(0)).toBe(0);
    expect([...gaps].sort((a, b) => a - b)).toEqual(gaps);
  });
  it("shows the other nights' photos, never its own and never one that is missing", () => {
    expect(pagesFor(["a", "b", null, "c", "b"], "b", 3, 0)).toEqual(["a", "c"]);
    expect(pagesFor(["a", "b", "c", "d"], "d", 2, 1)).toEqual(["b", "c"]);
    expect(pagesFor(["a", null], "a", 3, 0)).toEqual([]);
  });
});

describe("turning the week", () => {
  it("has the new photo off the page at the start and in its place at the end, either way", () => {
    expect(turnAt(0, 1).over).toBe("translateX(100%)");
    expect(turnAt(0, -1).over).toBe("translateX(-100%)");
    for (const dir of [1, -1] as const) expect(turnAt(1, dir).over).toMatch(/^translateX\(-?0%\)$/);
  });
  it("waits for the new week once, and only once", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    // jsdom has no animations; the turn only checks that the browser does.
    Object.defineProperty(Element.prototype, "animate", { configurable: true, value: () => ({ finished: Promise.resolve() }) });
    expect(turning()).toBe(false);
    document.body.innerHTML = '<p data-testid="tonight-name">Falafel pitas</p>';
    leave(1);
    expect(turning()).toBe(true);
    arrive();
    expect(turning()).toBe(false);
    expect(totalLeft()).toBeNull();
    delete (Element.prototype as { animate?: unknown }).animate;
  });
});

describe("a browser that cannot animate, or a person who asked for less motion", () => {
  const page = () => {
    document.body.innerHTML =
      '<nav aria-label="Main"><a href="/list">List</a></nav><div id="r" style="position:relative"><p id="a">Meat and seafood</p><div id="b" data-testid="list-row">Chicken</div></div>';
    return document.body.innerHTML;
  };
  it("gets the page as it is, with nothing added", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const before = page();
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    await riseAll([{ el: a }]);
    writeAll([{ row: b, delay: 0 }]);
    turnWords([{ el: a, was: "Pantry" }]);
    writeList(document.getElementById("r"));
    leave(1);
    arrive();
    expect(document.body.innerHTML).toBe(before);
  });
  it("finds no tab that is not on screen", () => {
    page();
    expect(tabFor("/list")).toBeNull();
  });
});
