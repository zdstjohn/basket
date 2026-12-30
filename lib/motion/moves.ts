import { DUR, prefersReducedMotion } from "./motion";

/*
 * The small moves every bespoke moment is made of: words that rise off their line, lines that write themselves, photos
 * that travel. Everything here runs on the compositor (transform and opacity only), adds nothing to React's tree that
 * React has to know about, cleans up after itself, and does nothing at all under reduced motion. Nothing waits for one.
 */

const EASE_FALLBACK = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const easings = new Map<string, string>();

/** An easing token as the browser can use it (read once). */
export function ease(name: "snap" | "settle" | "out"): string {
  let v = easings.get(name);
  if (!v) {
    const token = name === "out" ? "--bk-ease-out" : `--bk-spring-${name}`;
    try {
      v = getComputedStyle(document.documentElement).getPropertyValue(token).trim() || EASE_FALLBACK;
    } catch {
      v = EASE_FALLBACK;
    }
    easings.set(name, v);
  }
  return v;
}

/** True when nothing should travel: the person asked for less motion, or the browser cannot animate. */
export const still = (): boolean =>
  typeof document === "undefined" || typeof Element.prototype.animate !== "function" || prefersReducedMotion();

export type MoveOptions = { ms?: number; delay?: number; easing?: string; fill?: FillMode };

/** Plays one move and resolves when it is over, however it ends. An easing the browser cannot read falls back to a plain one. */
export function move(el: Element | null | undefined, frames: Keyframe[], o: MoveOptions = {}): Promise<void> {
  if (!el || still()) return Promise.resolve();
  const options = { duration: o.ms ?? DUR.snap, delay: o.delay ?? 0, fill: o.fill ?? "backwards" } as const;
  let a: Animation;
  try {
    a = el.animate(frames, { ...options, easing: o.easing ?? ease("snap") });
  } catch {
    a = el.animate(frames, { ...options, easing: "ease-out" });
  }
  return a.finished.then(
    () => undefined,
    () => undefined,
  );
}

const inView = (r: DOMRect): boolean => r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
/** On screen right now. What cannot be seen is never animated. */
export const seen = (el: Element | null | undefined): el is Element => !!el && inView(el.getBoundingClientRect());

/** More words than this rise a line at a time instead of a word at a time. */
const MAX_WORDS = 14;

/** Plain text and nothing else inside: the only thing these moves may take apart. */
const plain = (el: HTMLElement): boolean => el.childNodes.length === 1 && el.firstChild?.nodeType === Node.TEXT_NODE;

/** A piece of text as it stands on the page: a word, or the part of one that is on this line. */
type Piece = { text: string; x: number; y: number; h: number };

/** Where plain text stands, by line: read from the text itself, so nothing is changed to find out. */
function linesOf(el: HTMLElement): Piece[][] {
  const node = el.firstChild as Text;
  const range = document.createRange();
  const at = (from: number, to: number): DOMRect => {
    range.setStart(node, from);
    range.setEnd(node, to);
    return range.getClientRects()[0] ?? range.getBoundingClientRect();
  };
  const out: Piece[][] = [];
  let top: number | null = null;
  const add = (from: number, to: number) => {
    const r = at(from, to);
    const piece = { text: node.data.slice(from, to), x: r.left, y: r.top, h: r.height };
    if (top === null || Math.abs(r.top - top) > 6) out.push([piece]);
    else out[out.length - 1].push(piece);
    top = r.top;
  };
  for (const m of node.data.matchAll(/\S+/g)) {
    let from = m.index;
    const end = from + m[0].length;
    // "Slow-cooker" may stand on two lines: each part of it is a piece of its own.
    for (let i = from + 1; i < end; i++) {
      if (!/[-\u2010\u2013\u2014/]/.test(node.data[i - 1])) continue;
      if (Math.abs(at(i, i + 1).top - at(from, from + 1).top) > 6) {
        add(from, i);
        from = i;
      }
    }
    add(from, end);
  }
  return out;
}

/** The words of each line, as the text breaks right now. Empty for anything but plain text. */
export const breaksOf = (el: HTMLElement): string[] => (plain(el) ? linesOf(el).map((line) => line.map((p) => p.text).join(" ")) : []);

/**
 * Covers text with a copy of itself, piece by piece, each behind a mask of its own, and returns what moves behind them,
 * by line. The text itself is never taken apart: it keeps its place (see-through while it is covered, app/globals.css), so
 * nothing on the page can move when the copy arrives or leaves. The copy's words are drawn by CSS and are not text.
 * `whole` keeps a line in one piece.
 */
function cover(el: HTMLElement, lines: Piece[][], color: string, base: DOMRect, whole: boolean): { over: HTMLElement; inner: HTMLElement[][] } {
  const over = document.createElement("span");
  over.className = "bk-rising";
  over.setAttribute("aria-hidden", "true");
  over.style.color = color;
  const inner = lines.map((line) =>
    (whole ? [{ ...line[0], text: line.map((p) => p.text).join(" ") }] : line).map(({ text, x, y, h }) => {
      const m = document.createElement("span");
      m.className = whole ? "bk-line" : "bk-word";
      m.style.cssText = `left:${x - base.left}px;top:${y - base.top}px;height:${h}px;line-height:${h}px`;
      const w = document.createElement("span");
      w.dataset.w = text;
      m.append(w);
      over.append(m);
      return w;
    }),
  );
  el.append(over);
  return { over, inner };
}

/** Where a cover's 0, 0 is: the corner of the box, or of its first line when the text runs in a line of its own. */
const cornerOf = (el: HTMLElement): DOMRect => el.getClientRects()[0] ?? el.getBoundingClientRect();
const colorOf = (el: HTMLElement): string => getComputedStyle(el).color;

export type Rise = { el: HTMLElement | null | undefined; delay?: number };

/**
 * Words rise off their line, line by line. Each element must hold plain text and nothing else. React may change the text in
 * the middle: the new words then simply stand. Everything is measured before anything is changed, so however many rise
 * together the page is laid out once.
 */
export function riseAll(items: Rise[]): Promise<void> {
  if (still()) return Promise.resolve();
  const read = items.flatMap(({ el, delay }) => (el && plain(el) && seen(el) ? [{ el, delay: delay ?? 0, lines: linesOf(el), color: colorOf(el), base: cornerOf(el) }] : []));
  const moving = read.map((r) => {
    const { over, inner } = cover(r.el, r.lines, r.color, r.base, r.lines.flat().length > MAX_WORDS);
    let i = 0;
    const all = inner.flatMap((line, n) => line.map((w) => move(w, [{ transform: "translateY(112%)" }, { transform: "none" }], { ms: 480, delay: r.delay + n * 60 + i++ * 14 })));
    return { over, all };
  });
  return Promise.all(moving.flatMap((m) => m.all)).then(() => moving.forEach(({ over }) => over.remove()));
}

export const rise = (el: HTMLElement | null | undefined, o: { delay?: number } = {}): Promise<void> => riseAll([{ el, delay: o.delay }]);

/**
 * Lines write themselves from left to right: a slip of the page's own colour over each draws back. The rows under them are
 * never touched, and they are real, tappable rows from the first frame. A row must be `relative`.
 */
export function writeAll(rows: { row: HTMLElement; delay: number }[]): void {
  if (still()) return;
  const slips = rows.map(({ row, delay }) => {
    const slip = document.createElement("span");
    slip.setAttribute("aria-hidden", "true");
    slip.className = "bk-slip";
    row.append(slip);
    return { slip, delay };
  });
  void Promise.all(slips.map(({ slip, delay }) => move(slip, [{ transform: "none" }, { transform: "scaleX(0)" }], { ms: 420, delay, easing: ease("out"), fill: "both" }))).then(() => slips.forEach(({ slip }) => slip.remove()));
}

/** An icon draws itself, stroke after stroke. */
export function ink(svg: SVGElement | null | undefined): void {
  if (!svg || still()) return;
  svg.querySelectorAll<SVGGeometryElement>("path, rect, circle, line, polyline").forEach((p, i) => {
    const n = p.getTotalLength?.() ?? 0;
    if (n > 0) void move(p, [{ strokeDasharray: `${n}`, strokeDashoffset: `${n}` }, { strokeDasharray: `${n}`, strokeDashoffset: "0" }], { ms: 340, delay: i * 45, easing: ease("out") });
  });
}

export type Box = { x: number; y: number; w: number; h: number };
export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
export const midX = (b: Box): number => b.x + b.w / 2;
export const midY = (b: Box): number => b.y + b.h / 2;

/** The picture on screen in a photo box: null while it is loading, or when there is none. */
export function pictureIn(el: Element | null | undefined): string | null {
  const img = el?.querySelector<HTMLImageElement>('[data-photo-state="ready"] > img') ?? (el?.matches('[data-photo-state="ready"]') ? el.querySelector("img") : null);
  return img && img.complete && img.naturalWidth > 0 ? img.currentSrc || img.src : null;
}

/** A picture that is already here shows at once: the fade a fresh download gets would hide it while it moves. */
export function solid(img: HTMLImageElement | null | undefined): () => void {
  if (!img?.complete) return () => {};
  img.style.transition = "none";
  img.style.opacity = "1";
  return () => {
    img.style.opacity = "";
    // The class has taken over by now; let it, before transitions are allowed again.
    requestAnimationFrame(() => (img.style.transition = ""));
  };
}

/** A loose copy of a photo above the page. It never takes a tap and is not read out. */
export function loosePhoto(src: string, w: number, h: number): HTMLElement {
  const el = document.createElement("span");
  el.setAttribute("aria-hidden", "true");
  el.className = "bk-loose";
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.referrerPolicy = "no-referrer";
  el.append(img);
  document.body.append(el);
  return el;
}

/** The path of a hop: up off the page, over, and down into `to`, getting smaller. Thirteen stops, so one animation carries it. */
export function hopFrames(from: Box, to: Box): Keyframe[] {
  const end = Math.min(1, 20 / Math.max(from.w, from.h));
  const dx = midX(to) - from.w / 2 - from.x;
  const dy = midY(to) - from.h / 2 - from.y;
  const lift = 34;
  const out: Keyframe[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const across = t * t * (3 - 2 * t);
    // A thrown thing: it leaves upward, and falls faster and faster.
    const y = -4 * lift * t * (1 - t) + dy * t * t;
    const s = t < 0.3 ? 1 + 0.12 * (t / 0.3) : 1.12 + (end - 1.12) * ((t - 0.3) / 0.7) ** 1.4;
    out.push({ offset: t, transform: `translate(${(from.x + dx * across).toFixed(1)}px, ${(from.y + y).toFixed(1)}px) scale(${s.toFixed(3)})` });
  }
  return out;
}

/** A copy of a photo hops into `to` (a tab), and the tab feels it. */
export function hop(src: string, from: Box, to: Element, delay = 0, at: Box = boxOf(to)): Promise<void> {
  if (still()) return Promise.resolve();
  const el = loosePhoto(src, from.w, from.h);
  return move(el, hopFrames(from, at), { ms: 520, delay, easing: "linear", fill: "both" }).then(() => {
    el.remove();
    // The whole tab dips, not its icon alone: a browser moves an icon inside a picture on the page's own thread.
    void move(to.closest("a") ?? to, [{ transform: "none" }, { transform: "translateY(3px) scale(0.94)" }, { transform: "none" }], { ms: 300, easing: ease("out") });
  });
}

/** The tab for a screen, whichever menu is on show: its icon in the bottom bar, its word in the top menu. */
export function tabFor(href: string): Element | null {
  for (const a of document.querySelectorAll(`nav[aria-label="Main"] a[href="${href}"]`)) {
    const mark = a.querySelector("svg") ?? a;
    if (mark.getBoundingClientRect().width > 0) return mark;
  }
  return null;
}

/** Words that are leaving: a copy of `el` where it stands, whose words go out over the top of its line. React may already have taken `el` away. */
export function leaveWords(el: HTMLElement | null | undefined): void {
  if (!el || still() || !seen(el)) return;
  const at = boxOf(el);
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  copy.removeAttribute("data-testid");
  copy.removeAttribute("data-flip-key");
  copy.setAttribute("aria-hidden", "true");
  copy.style.cssText = `position:fixed;margin:0;overflow:clip;pointer-events:none;left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px`;
  const inner = document.createElement("span");
  inner.style.display = "block";
  inner.append(...copy.childNodes);
  copy.append(inner);
  document.body.append(copy);
  void move(inner, [{ transform: "none" }, { transform: "translateY(-104%)" }], { ms: DUR.base, easing: "cubic-bezier(0.5, 0, 0.8, 0.4)", fill: "both" }).then(() => copy.remove());
}

/**
 * New words take the place of old ones (plain text, already changed): the old lines go out over the top and the new ones
 * come up, or the other way round going back. Each `el` needs a positioned parent, which holds the old words meanwhile.
 */
export function turnWords(items: { el: HTMLElement | null; was: string }[], dir: 1 | -1 = 1): void {
  if (still()) return;
  const set = items.flatMap(({ el, was }) => (el && plain(el) && el.textContent !== was && seen(el) ? [{ el, was, at: [el.offsetLeft, el.offsetTop, el.offsetWidth] }] : []));
  const pairs = set.map(({ el, was, at }) => {
    const old = document.createElement("div");
    old.className = `${el.className} bk-leaving`;
    old.setAttribute("aria-hidden", "true");
    old.style.left = `${at[0]}px`;
    old.style.top = `${at[1]}px`;
    old.style.width = `${at[2]}px`;
    old.textContent = was;
    el.after(old);
    return { el, old };
  });
  // One layout for all of them.
  const read = pairs.map(({ el, old }) => [el, old].map((e) => ({ lines: linesOf(e), color: colorOf(e), base: cornerOf(e) })));
  const moving = pairs.flatMap(({ el, old }, n) => {
    const [a, b] = read[n];
    const into = cover(el, a.lines, a.color, a.base, true);
    const out = cover(old, b.lines, b.color, b.base, true);
    out.inner.flat().forEach((w, i) => void move(w, [{ transform: "none" }, { transform: `translateY(${-112 * dir}%)` }], { ms: 200, delay: i * 18, easing: "cubic-bezier(0.5, 0, 0.8, 0.4)", fill: "both" }));
    return [{ old, over: into.over, all: into.inner.flat().map((w, i) => move(w, [{ transform: `translateY(${112 * dir}%)` }, { transform: "none" }], { ms: 420, delay: 110 + i * 40 })) }];
  });
  void Promise.all(moving.flatMap((m) => m.all)).then(() => {
    for (const { old, over } of moving) {
      old.remove();
      over.remove();
    }
  });
}
