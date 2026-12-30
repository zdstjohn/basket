import { DUR } from "./motion";
import { tick } from "./haptics";
import { hushTurn } from "./page-turn";
import { boxOf, ease, loosePhoto, midX, midY, move, riseAll, seen, solid, still, type Box } from "./moves";

/*
 * Plan my week leafs through the family's dinners like a cookbook: each open night flicks past a few photos and stops on
 * its own, one night after another. The pages are only the week's own photos, so nothing extra is ever downloaded.
 */

export type LeafNight = { day: string; photo: string | null; /** What the frame showed before (a Swap), under the first page. */ was: string | null };

/** The gaps between flicks: quick, then slower, as a thumb lets go. */
const GAPS = [0, 120, 150, 210];
const FLICK = 260;
const LAND = 420;
/** From one night's landing to the next. */
const NEXT = 120;
/** Photos still on their way get this long; after that the pages go with what is here. */
const WAIT_MS = 350;

const arriving = (src: string): Promise<unknown> => {
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = src;
  return img.complete ? Promise.resolve() : img.decode().catch(() => undefined);
};

/** When page `i` of `pages` starts, in ms: the last one is the dinner itself. */
export function flickAt(i: number): number {
  let t = 0;
  for (let k = 1; k <= i; k++) t += GAPS[Math.min(k, GAPS.length - 1)];
  return t;
}

/** The photos a night leafs through before its own: the other nights', never its own, never the same one twice in a row. */
export function pagesFor(pool: (string | null)[], own: string | null, n: number, turn: number): string[] {
  const others = [...new Set(pool)].filter((s): s is string => !!s && s !== own);
  if (others.length === 0) return [];
  return Array.from({ length: Math.min(n, others.length) }, (_, i) => others[(turn + i) % others.length]);
}

/** Leafs every night in `nights` to its dinner. Called as they appear, before they are painted. */
export function leafIn(nights: LeafNight[], pool: (string | null)[]): void {
  if (still()) return;
  const shown = nights.flatMap((n) => {
    const row = document.querySelector<HTMLElement>(`[data-testid="plan-night-${n.day}"]`);
    const frame = row?.querySelector<HTMLElement>("[data-photo-state]");
    return row && frame && seen(row) ? [{ ...n, row, frame }] : [];
  });
  const set = shown.map((n, k) => {
    const cover = document.createElement("span");
    cover.setAttribute("aria-hidden", "true");
    cover.className = "bk-leaf";
    const add = (src: string) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      cover.append(img);
      return img;
    };
    if (n.was) add(n.was);
    const pages = [...pagesFor(pool, n.photo, n.was ? 2 : 3, k * 2), ...(n.photo ? [n.photo] : [])].map((src) => {
      const img = add(src);
      img.style.transform = "translateX(101%)";
      return img;
    });
    n.frame.append(cover);
    const name = n.row.querySelector<HTMLElement>('[data-testid="plan-name"]');
    const words = [...n.row.querySelectorAll<HTMLElement>("[data-plan-words]")];
    // The words wait for their photo, but only as long as it takes: they are in the page all along.
    for (const el of [name, ...words]) if (el) el.style.opacity = "0";
    return { ...n, cover, pages, name, words };
  });
  const go = () => {
    for (const { name, words } of set) for (const el of [name, ...words]) if (el) el.style.opacity = "";
    void riseAll(set.map(({ name, pages }, k) => ({ el: name, delay: k * NEXT + flickAt(Math.max(0, pages.length - 1)) + 60 })));
    set.forEach(({ frame, cover, pages, words }, k) => {
      const base = k * NEXT;
      const last = pages.length - 1;
      const lands = base + flickAt(Math.max(0, last));
      const done = solid(frame.querySelector<HTMLImageElement>(":scope > img"));
      const turns = pages.map((img, i) =>
        move(img, [{ transform: "translateX(101%)" }, { transform: "none" }], { ms: i === last ? LAND : FLICK, delay: base + flickAt(i), easing: i === last ? ease("snap") : ease("out"), fill: "both" }),
      );
      void Promise.all(turns).then(() => {
        cover.remove();
        done();
      });
      for (const el of words) void move(el, [{ opacity: 0 }, { opacity: 1 }], { ms: DUR.base, delay: lands + 200, easing: ease("out") });
    });
    if (set.length > 0) setTimeout(() => tick(), (set.length - 1) * NEXT + flickAt(3));
  };
  void Promise.race([Promise.all([...new Set(set.flatMap((s) => (s.photo ? [s.photo] : [])))].map(arriving)), new Promise((r) => setTimeout(r, WAIT_MS))]).then(go);
}

/* "Use this week": the dinners go from the plan to their days on the week. */

type Carried = { at: number; photos: { day: string; src: string; box: Box }[] };
let carried: Carried | null = null;

/** Called at the tap: remembers where each drafted photo is. */
export function carry(days: string[]): void {
  carried = null;
  if (still()) return;
  const photos = days.flatMap((day) => {
    const frame = document.querySelector<HTMLElement>(`[data-testid="plan-night-${day}"] [data-photo-state="ready"]`);
    const img = frame?.querySelector("img");
    return frame && img && seen(frame) ? [{ day, src: img.currentSrc || img.src, box: boxOf(frame) }] : [];
  });
  if (photos.length === 0) return;
  carried = { at: Date.now(), photos };
  hushTurn();
}

/** Called as the week appears: the photos fly to their days. `frameOf` finds a day's small photo. */
export function putDown(frameOf: (day: string) => HTMLElement | null): void {
  const c = carried;
  carried = null;
  if (!c || still() || Date.now() - c.at > 8000) return;
  c.photos.forEach(({ day, src, box }, i) => {
    const frame = frameOf(day);
    if (!seen(frame)) return;
    const to = boxOf(frame);
    const grown = Math.min(box.h / to.h, box.w / to.w);
    const el = loosePhoto(src, to.w, to.h);
    const delay = i * 55;
    const ms = DUR.settle;
    void move(frame, [{ opacity: 0 }, { opacity: 0 }], { ms: ms + delay, easing: "linear" });
    void move(
      el,
      [
        { transform: `translate(${midX(box) - to.w / 2}px, ${midY(box) - to.h / 2}px) scale(${grown})` },
        { transform: `translate(${to.x}px, ${to.y}px) scale(1)` },
      ],
      { ms, delay, easing: ease("settle"), fill: "both" },
    ).then(() => el.remove());
    if (i === c.photos.length - 1) setTimeout(() => tick(), delay + 300);
  });
}
