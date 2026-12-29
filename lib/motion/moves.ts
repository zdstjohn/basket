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

/** The words of plain text, by line, as the browser broke them: read from the text itself, so nothing is changed to find out. */
function linesOf(el: HTMLElement): string[][] {
  const node = el.firstChild as Text;
  const range = document.createRange();
  const out: string[][] = [];
  let top: number | null = null;
  for (const m of node.data.matchAll(/\S+/g)) {
    range.setStart(node, m.index);
    range.setEnd(node, m.index + 1);
    const y = range.getBoundingClientRect().top;
    if (top === null || Math.abs(y - top) > 6) {
      out.push([m[0]]);
      top = y;
    } else out[out.length - 1].push(m[0]);
  }
  return out;
}

/** Puts each part behind a mask of its own and returns what moves behind them, by line. `whole` keeps a line in one piece. */
function mask(el: HTMLElement, lines: string[][], whole: boolean): HTMLElement[][] {
  const parts: Node[] = [];
  const inner = lines.map((words) =>
    (whole ? [words.join(" ")] : words).map((text) => {
      if (parts.length > 0) {
        // A kept space, not a collapsing one: Safari reads the last word of a line and the first of the next as one word otherwise.
        const gap = document.createElement("span");
        gap.className = "bk-gap";
        gap.textContent = " ";
        parts.push(gap);
      }
      const m = document.createElement("span");
      m.className = whole ? "bk-line" : "bk-word";
      const w = document.createElement("span");
      w.textContent = text;
      m.append(w);
      parts.push(m);
      return w;
    }),
  );
  el.replaceChildren(...parts);
  return inner;
}

export type Rise = { el: HTMLElement | null | undefined; delay?: number };

/**
 * Words rise off their line, line by line. Each element must hold plain text and nothing else; the text is put back as it
 * was once they have all landed (React may change it in the middle: its words then stand). Everything is measured before
 * anything is changed, so however many rise together the page is laid out once.
 */
export function riseAll(items: Rise[]): Promise<void> {
  if (still()) return Promise.resolve();
  const read = items.flatMap(({ el, delay }) => (el && plain(el) && seen(el) ? [{ el, delay: delay ?? 0, text: el.textContent ?? "", lines: linesOf(el) }] : []));
  const moving = read.map((r) => {
    const inner = mask(r.el, r.lines, r.lines.flat().length > MAX_WORDS);
    let i = 0;
    const all = inner.flatMap((line, n) => line.map((w) => move(w, [{ transform: "translateY(132%)" }, { transform: "none" }], { ms: 480, delay: r.delay + n * 60 + i++ * 14 })));
    return { ...r, first: inner[0]?.[0], all };
  });
  return Promise.all(moving.flatMap((m) => m.all)).then(() => {
    for (const { el, text, first } of moving) if (first && el.contains(first)) el.textContent = text;
  });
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
    return { el, old, text: el.textContent ?? "" };
  });
  const lines = pairs.map(({ el, old }) => ({ el: linesOf(el), old: linesOf(old) })); // one layout for all of them
  const moving = pairs.flatMap(({ el, old, text }, n) => {
    const out = mask(old, lines[n].old, true).flat();
    const into = mask(el, lines[n].el, true).flat();
    out.forEach((w, i) => void move(w, [{ transform: "none" }, { transform: `translateY(${-132 * dir}%)` }], { ms: 200, delay: i * 18, easing: "cubic-bezier(0.5, 0, 0.8, 0.4)", fill: "both" }));
    return [{ el, old, text, first: into[0], all: into.map((w, i) => move(w, [{ transform: `translateY(${132 * dir}%)` }, { transform: "none" }], { ms: 420, delay: 110 + i * 40 })) }];
  });
  void Promise.all(moving.flatMap((m) => m.all)).then(() => {
    for (const { el, old, text, first } of moving) {
      old.remove();
      if (first && el.contains(first)) el.textContent = text;
    }
  });
}
