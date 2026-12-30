// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hushTurn, lift, turn, turnWay } from "@/lib/motion/page-turn";

describe("turnWay", () => {
  it("goes onward to a tab on the right and to a screen opened from here, and back the other way", () => {
    expect(turnWay("/week", "/list")).toBe(1);
    expect(turnWay("/list", "/favorites")).toBe(-1);
    expect(turnWay("/week", "/week/plan")).toBe(1);
    expect(turnWay("/week/plan", "/week")).toBe(-1);
    expect(turnWay("/favorites", "/cook")).toBe(1);
    expect(turnWay("/cook", "/list")).toBe(-1);
  });
});

describe("the leaf", () => {
  let calls: { frames: Keyframe[]; done: () => void }[] = [];
  let reduced = false;
  const screen = (html: string) => {
    document.body.innerHTML = `<div class="shell"><div class="column"><main>${html}</main></div></div>`;
    return document.querySelector("main")!;
  };
  /** What React does between the two: the old screen's nodes go, the new one's come. */
  const swap = (main: HTMLElement, html: string) => {
    for (const n of [...main.childNodes]) n.remove();
    main.innerHTML = html;
  };
  beforeEach(() => {
    calls = [];
    reduced = false;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    Element.prototype.animate = function (frames: unknown) {
      let done = () => {};
      const finished = new Promise<void>((r) => (done = r));
      calls.push({ frames: frames as Keyframe[], done });
      return { finished, cancel() {} } as unknown as Animation;
    } as never;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("is the old screen's own elements, unseen by readers and tests, over a new one that is already there, and goes", async () => {
    const main = screen('<p id="a" data-testid="old">Old</p>');
    const old = main.firstChild;
    const leaf = lift(main, "/week");
    swap(main, "<p>New</p>");
    turn(leaf, main, "/list");
    const over = document.querySelector(".bk-turn")!;
    expect(main.textContent).toBe("New");
    expect(over.contains(old)).toBe(true);
    expect(over.getAttribute("aria-hidden")).toBe("true");
    expect(over.querySelector("[id], [data-testid], main")).toBeNull();
    expect(calls[0].frames[1]).toEqual({ transform: "translateX(-100%)" });
    calls[0].done();
    await vi.waitFor(() => expect(document.querySelector(".bk-turn")).toBeNull());
  });

  it("waits for a screen still fetching its words, but only a moment", async () => {
    const main = screen("<p>Old</p>");
    const leaf = lift(main, "/list");
    swap(main, "<i data-waiting></i>");
    turn(leaf, main, "/week");
    expect(calls).toHaveLength(0);
    main.innerHTML = "<p>Words</p>";
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].frames[1]).toEqual({ transform: "translateX(100%)" });
  });

  it("only fades when photos are already travelling, and a second turn clears the first", () => {
    const main = screen("<p>One</p>");
    hushTurn();
    const first = lift(main, "/week");
    swap(main, "<p>Two</p>");
    turn(first, main, "/list");
    expect(calls[0].frames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    const second = lift(main, "/list");
    swap(main, "<p>Three</p>");
    turn(second, main, "/week");
    expect(document.querySelectorAll(".bk-turn")).toHaveLength(1);
  });

  it("adds nothing under reduced motion", () => {
    reduced = true;
    const main = screen("<p>Old</p>");
    const leaf = lift(main, "/week");
    expect(leaf).toBeNull();
    turn(leaf, main, "/list");
    expect(document.querySelector(".bk-turn")).toBeNull();
  });
});
