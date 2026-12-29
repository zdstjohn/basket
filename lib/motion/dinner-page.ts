import { DUR } from "./motion";
import { boxOf, ease, move, rise, seen, still, writeAll, type Box } from "./moves";

/*
 * Stepping into a dinner. The photo grows by a view transition (view-transition.ts); this is everything around it: the
 * name travels from the week to the top of its page, and what you need writes itself, line by line.
 */

/** Lines past this many are simply there: by then the eye has moved on, and each one is work. */
const MOST_LINES = 8;

export type NameAt = { box: Box; size: number } | null;

const lines = (el: Element, h: number): number => Math.round(h / (parseFloat(getComputedStyle(el).lineHeight) || h || 1));
const sizeOf = (el: Element): number => parseFloat(getComputedStyle(el).fontSize) || 16;

/** Where the tapped dinner's name is on the week, read at the tap: from its row, or from under tonight's photo. */
export function nameAt(tapped: HTMLElement | null): NameAt {
  if (still() || !tapped) return null;
  const el = tapped.dataset.testid === "tonight-photo" ? document.querySelector('[data-testid="tonight-name"]') : tapped.querySelector("[data-row-name]");
  if (!seen(el)) return null;
  return { box: boxOf(el), size: sizeOf(el) };
}

/** Called as the page appears under the growing photo, before it is painted. */
export function arrivePage(from: NameAt): void {
  if (still()) return;
  const panel = document.querySelector<HTMLElement>('dialog[open] [data-testid="sheet-panel"]');
  const name = panel?.querySelector<HTMLElement>("[data-page-name]");
  if (!panel || !name) return;
  const to = boxOf(name);
  // The name goes from one place to the other only where the page fills the screen and it breaks the same way in both.
  const fills = panel.offsetWidth >= window.innerWidth;
  const scale = from ? from.size / sizeOf(name) : 1;
  const own = lines(name, to.h);
  const travels = from && fills && own === Math.round(from.box.h / (to.h / own) / scale);
  const head = name.parentElement;
  // Only what the name passes over on its way up.
  const rest = travels ? [...(head?.querySelectorAll(":scope > :not([data-page-name])") ?? []), ...(head?.parentElement?.children ?? [])].filter((el) => el !== head && seen(el) && boxOf(el).y < from.box.y + from.box.h) : [];
  const rows = [...panel.querySelectorAll<HTMLElement>("[data-writes]")].filter(seen).slice(0, MOST_LINES);

  void move(panel, [{ opacity: 0 }, { opacity: 1 }], { ms: 200, easing: ease("out") });
  if (from && travels) {
    name.style.transformOrigin = "0 0";
    void move(name, [{ transform: `translate(${from.box.x - to.x}px, ${from.box.y - to.y}px) scale(${scale})` }, { transform: "none" }], { ms: DUR.slow + 60 }).then(() => {
      name.style.transformOrigin = "";
    });
  } else {
    void rise(name, { delay: 140 });
  }
  // What is under the name waits until it has passed.
  for (const el of rest) void move(el, [{ opacity: 0 }, { opacity: 1 }], { ms: 180, delay: 170, easing: ease("out") });
  writeAll(rows.map((row, n) => ({ row, delay: 200 + n * 38 })));
}
