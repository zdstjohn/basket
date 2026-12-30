import { DUR } from "./motion";
import { tick } from "./haptics";
import { ease, move, riseAll, seen, solid, still, type Rise } from "./moves";

/*
 * The week turns like a page: next week's photo comes over this one, the seven small photos change inside their frames,
 * and the words follow. The screen itself starts afresh when the week changes (WeekScope), so the turn has two halves:
 * `leave` keeps hold of the pictures on screen at the tap, and `arrive` plays them out under the new ones. The new week
 * is whole and tappable from its first frame; the old pictures are only the browser's own, already decoded.
 */

export type Dir = 1 | -1;
type Leaving = { dir: Dir; from: number; at: number; hero: Element | null; frames: Map<string, HTMLImageElement>; words: Map<string, string> };

/** A new week that takes longer than this to arrive simply appears. */
const STALE_MS = 1500;
/** How far the old photo goes, and the new one lags inside its frame: the depth between two pages. */
const UNDER = 30;
const LAG = 68;
const DIM = 0.45;

let leaving: Leaving | null = null;

const hero = () => document.querySelector<HTMLElement>('[data-testid="tonight-photo"]');
const TOTAL = '[data-testid="week-total"]';
const WORDS = ['[data-testid="tonight-name"]', '[data-testid="tonight-line"]', '[data-testid="tonight-who"]'];

/** Every small photo that can be seen, by its place on the page. */
function frames(): Map<string, HTMLElement> {
  const out = new Map<string, HTMLElement>();
  document.querySelectorAll<HTMLElement>('[data-testid="day-strip"] li').forEach((li, i) => {
    const f = li.querySelector<HTMLElement>("[data-photo-state]");
    if (f) out.set(`strip:${i}`, f);
  });
  document.querySelectorAll<HTMLElement>('[data-testid^="day-row-"]').forEach((row) => {
    const f = row.querySelector<HTMLElement>("[data-photo-state]");
    if (f) out.set(row.dataset.testid ?? "", f);
  });
  for (const [k, f] of out) if (!seen(f)) out.delete(k);
  return out;
}

/** Called at the tap (or when a finger lets go), before the address changes. `from` is how far a finger already turned it. */
export function leave(dir: Dir, from = 0): void {
  if (still()) return;
  const held = new Map<string, HTMLImageElement>();
  for (const [k, f] of frames()) {
    const img = f.querySelector("img");
    if (img) held.set(k, img);
  }
  const words = new Map([...WORDS, TOTAL].map((q) => [q, document.querySelector(q)?.textContent ?? ""]));
  leaving = { dir, from, at: performance.now(), hero: hero()?.firstElementChild ?? null, frames: held, words };
}

/** True between a tap on the other week and that week being on screen. */
export const turning = (): boolean => leaving !== null && performance.now() - leaving.at < STALE_MS;

/** The total of the week being turned from, for the new one's digits to roll from; null when no turn is waiting. */
export const totalLeft = (): string | null => (turning() ? leaving?.words.get(TOTAL) || null : null);

/** Where the two photos are when the page is `p` of the way over (0 to 1). */
export const turnAt = (p: number, dir: Dir) => ({
  over: `translateX(${dir * (1 - p) * 100}%)`,
  overInner: `translateX(${-dir * (1 - p) * LAG}%)`,
  under: `translateX(${-dir * p * UNDER}%)`,
  underLight: 1 - DIM * p,
});

/** Called once the new week is on the page, before it is painted. Does nothing unless a turn is waiting. */
export function arrive(): void {
  const was = leaving;
  leaving = null;
  if (!was || still() || performance.now() - was.at > STALE_MS) return;
  const { dir } = was;
  // Read everything first, then change it, so the page is laid out once.
  const words: Rise[] = WORDS.flatMap((q, i) => {
    const el = document.querySelector<HTMLElement>(q);
    return el && el.textContent !== was.words.get(q) ? [{ el, delay: 90 + i * 50 }] : [];
  });
  [...document.querySelectorAll<HTMLElement>('[data-testid^="day-row-"] [data-row-name]')].filter(seen).forEach((el, i) => words.push({ el, delay: 60 + i * 34 }));
  const now = [...frames()];
  const settle = { ms: DUR.settle, easing: ease("snap"), fill: "both" as const };

  const box = hero();
  const nu = box?.firstElementChild;
  const big = !!box && seen(box);
  void riseAll(words);
  if (box && nu && was.hero && big) {
    const under = document.createElement("span");
    under.setAttribute("aria-hidden", "true");
    under.className = "bk-under";
    under.append(was.hero);
    // With no photo it holds the old week's words: only a picture of them now, so nothing finds them by name.
    for (const el of [was.hero, ...was.hero.querySelectorAll("[id], [data-testid]")]) {
      el.removeAttribute("id");
      el.removeAttribute("data-testid");
    }
    box.prepend(under);
    const a = turnAt(was.from, dir);
    const b = turnAt(1, dir);
    const img = nu.querySelector("img");
    const done = solid(img);
    void move(was.hero, [{ transform: a.under, opacity: a.underLight }, { transform: b.under, opacity: b.underLight }], settle);
    void move(img, [{ transform: a.overInner }, { transform: "none" }], { ...settle, fill: "backwards" });
    void move(nu, [{ transform: a.over }, { transform: "none" }], { ...settle, fill: "backwards" }).then(() => {
      under.remove();
      done();
    });
    setTimeout(() => tick(), 220);
  }

  now.forEach(([key, f], i) => {
    const delay = (dir > 0 ? i : now.length - 1 - i) * 28;
    const img = f.querySelector("img");
    const old = was.frames.get(key);
    if (old && f.dataset.photoState !== "fallback") {
      f.append(old);
      void move(old, [{ transform: "none" }, { transform: `translateX(${-101 * dir}%)` }], { ms: 440, delay, fill: "both" }).then(() => old.remove());
    }
    const done = solid(img);
    void move(img, [{ transform: `translateX(${101 * dir}%)` }, { transform: "none" }], { ms: 440, delay }).then(done);
  });
}

/** The line under the chosen week glides over from the other one. Called by the switch once it shows the new week. */
export function glideLine(group: HTMLElement | null): void {
  if (!group || still()) return;
  const on = group.querySelector<HTMLElement>('[aria-current="true"]');
  const off = group.querySelector<HTMLElement>("a:not([aria-current])");
  const line = on?.querySelector<HTMLElement>("[data-week-line]");
  if (!on || !off || !line) return;
  const a = off.getBoundingClientRect();
  const b = on.getBoundingClientRect();
  if (b.width === 0) return;
  void move(line, [{ transform: `translateX(${a.left - b.left}px) scaleX(${a.width / b.width})` }, { transform: "none" }], { ms: DUR.settle, easing: ease("settle") });
}
