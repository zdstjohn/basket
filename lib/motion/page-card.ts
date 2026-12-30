import { DUR } from "./motion";
import { boxOf, ease, move, seen, solid, still, type Box } from "./moves";

/*
 * A dinner's page and its photo on the week are one card: the page opens out of the small photo and closes back into it.
 * The card is solid from its first frame to its last, so the page and the week are never drawn through each other: what
 * is inside its edges is the page, what is outside is the week. On a phone the week also clears to bare paper as the page opens, and comes back as it closes.
 *
 * Its edges move by transforms alone. A window is two boxes of the full size, one inside the other, each cutting off what
 * is outside it: the first is pushed to where the left and top edges are, the second back to where the right and bottom
 * edges are, and what is in them is pushed the other way by the same amount, so it stays where it was.
 */

type Picture = { src: string; w: number; h: number };
/** What fills the photo's frame: its picture, or the plum of a dinner with no photo. */
type Look = { picture: Picture | null; plum: boolean };
type Shape = { page: Box; photo: Box };

const GROW_MS = DUR.slow;
/** The photo goes home; the paper under it is in sooner, so what lands is the photo alone. */
const SHRINK_MS = DUR.snap;
const PAPER_IN_MS = 250;
/** The week is bare paper before the page's words begin (dinner-page.ts). */
const CLEAR_MS = 150;

const shift = (x: number, y: number): string => `translate(${x}px, ${y}px)`;

/** How a picture lies in a box it fills: the same crop as `object-fit: cover`. */
export function lies(p: { w: number; h: number }, box: Box): { x: number; y: number; scale: number } {
  const scale = Math.max(box.w / p.w, box.h / p.h);
  return { x: box.x + (box.w - p.w * scale) / 2, y: box.y + (box.h - p.h * scale) / 2, scale };
}

/** The three pushes that put a window on `box`, on a screen of `W` by `H`. */
export function pushes(box: Box, W: number, H: number): { outer: string; inner: string; back: string } {
  const [l, t, r, b] = [box.x, box.y, box.x + box.w - W, box.y + box.h - H];
  return { outer: shift(l, t), inner: shift(r - l, b - t), back: shift(-r, -b) };
}

const make = (className: string): HTMLElement => {
  const el = document.createElement("span");
  el.className = className;
  return el;
};

function frame(): { outer: HTMLElement; inner: HTMLElement; back: HTMLElement; now: () => Box } {
  const [outer, inner, back] = [make("bk-card-cut"), make("bk-card-cut"), make("bk-card-in")];
  outer.append(inner);
  inner.append(back);
  const now = (): Box => {
    const [a, b] = [outer.getBoundingClientRect(), inner.getBoundingClientRect()];
    return { x: a.left, y: a.top, w: b.right - a.left, h: b.bottom - a.top };
  };
  return { outer, inner, back, now };
}

type Card = { el: HTMLElement; photo: HTMLElement; now: () => Shape; done: Promise<void>; drop: () => void };
/** The card on its way right now, if any. */
let flying: Card | null = null;

/** Puts a card in `host` (before `before`) and moves it from one shape to the other. */
function fly(host: HTMLElement, before: Element | null, from: Shape, to: Shape, { picture, plum }: Look, { ms, paper = ms }: { ms: number; paper?: number }, onDrop: () => void): Card {
  const [W, H] = [window.innerWidth, window.innerHeight];
  const el = make("bk-card");
  el.setAttribute("aria-hidden", "true");
  const page = frame();
  const photo = frame();
  page.inner.classList.add("bk-card-page");
  photo.inner.classList.add(plum ? "bk-card-plain" : "bk-card-photo");
  el.append(page.outer, photo.outer);
  let img: HTMLImageElement | null = null;
  if (picture) {
    img = document.createElement("img");
    img.referrerPolicy = "no-referrer";
    img.decoding = "sync";
    img.alt = "";
    img.src = picture.src;
    // Laid out as large as it gets, so it is only ever made smaller.
    const big = Math.max(lies(picture, from.photo).scale, lies(picture, to.photo).scale);
    img.style.width = `${picture.w * big}px`;
    img.style.height = `${picture.h * big}px`;
    photo.back.append(img);
  }
  const place = (box: Box): string => {
    const [a, b, c] = [lies(picture!, box), lies(picture!, from.photo), lies(picture!, to.photo)];
    return `${shift(a.x, a.y)} scale(${a.scale / Math.max(b.scale, c.scale)})`;
  };
  host.insertBefore(el, before);

  const o = { ms, easing: ease("snap"), fill: "both" as const };
  const all = ([
    [page, from.page, to.page, paper],
    [photo, from.photo, to.photo, ms],
  ] as const).flatMap(([f, a, b, time]) => {
    const [p, q] = [pushes(a, W, H), pushes(b, W, H)];
    return (["outer", "inner", "back"] as const).map((k) => move(f[k], [{ transform: p[k] }, { transform: q[k] }], { ...o, ms: time }));
  });
  if (img) all.push(move(img, [{ transform: place(from.photo) }, { transform: place(to.photo) }], o));

  let dropped = false;
  const card: Card = {
    el,
    photo: photo.outer,
    now: () => ({ page: page.now(), photo: photo.now() }),
    drop: () => {
      if (dropped) return;
      dropped = true;
      if (flying === card) flying = null;
      el.remove();
      onDrop();
    },
    done: Promise.resolve(),
  };
  card.done = Promise.all(all).then(card.drop);
  flying = card;
  return card;
}

/** The picture showing in a photo box, with its own size; null while there is none. */
function pictureOf(box: Element | null | undefined): Picture | null {
  const img = box?.querySelector<HTMLImageElement>("img");
  return img && img.complete && img.naturalWidth > 0 ? { src: img.currentSrc || img.src, w: img.naturalWidth, h: img.naturalHeight } : null;
}

const lookOf = (box: Element): Look => ({
  picture: pictureOf(box),
  plum: box.matches('[data-photo-state="fallback"]') || !!box.querySelector('[data-photo-state="fallback"]'),
});

const panelNow = (): HTMLElement | null => document.querySelector<HTMLElement>('dialog[open] [data-testid="sheet-panel"]');

/** A page of its own, edge to edge (a phone), rather than a dialog in the middle. */
const fills = (panel: HTMLElement): boolean => panel.offsetWidth >= window.innerWidth;

export type Tapped = (Look & { box: Box }) | null;

/** The small photo that was tapped, read at the tap. Null when nothing should travel. */
export function readTapped(photo: HTMLElement | null): Tapped {
  return still() || !seen(photo) ? null : { box: boxOf(photo), ...lookOf(photo) };
}

/** Called as the page appears, before it is painted: the card grows out of the small photo, behind the page's words. */
export function openCard(from: NonNullable<Tapped>): void {
  flying?.drop();
  const panel = panelNow();
  const hero = panel?.querySelector<HTMLElement>("[data-sheet-photo]");
  if (!panel?.parentElement || !hero) return;
  const real = solid(hero.querySelector("img"));
  const to = { page: boxOf(panel), photo: boxOf(hero) };
  // The card is the page's paper and its photo until it is there.
  panel.classList.add("bk-on-card");
  const card = fly(panel.parentElement, panel, { page: from.box, photo: from.box }, to, from, { ms: GROW_MS }, () => {
    panel.classList.remove("bk-on-card");
    real();
  });
  if (!fills(panel)) return;
  const bare = make("bk-card-bare");
  card.el.prepend(bare);
  void move(bare, [{ opacity: 0 }, { opacity: 1 }], { ms: CLEAR_MS, easing: "linear", fill: "both" });
}

/**
 * Called before the page goes: keeps its shape and its photo; its words are gone with it. The returned function is called once the week is there
 * again, with the photo to close into; without one the card leaves over the bottom of the screen.
 */
export function closeCard(): (into: HTMLElement | null) => void {
  const panel = still() ? null : panelNow();
  const hero = panel?.querySelector<HTMLElement>("[data-sheet-photo]");
  if (!panel || !hero) return () => {};
  const half = flying;
  const from = half?.now() ?? { page: boxOf(panel), photo: boxOf(hero) };
  // A page scrolled down has its photo above the screen: it shows again at the top of the card.
  const hidden = from.photo.y + from.photo.h * 0.6 < from.page.y;
  if (hidden) from.photo.y = from.page.y;
  const look = lookOf(hero);
  const dim = panel.parentElement?.querySelector('[data-testid="sheet-scrim"]');
  const dimmed = dim ? Number(getComputedStyle(dim).opacity) : 0;
  // Pulled down, the week shows dimmed around the page already; otherwise a full page leaves bare paper behind.
  const bare = fills(panel) && !panel.style.transform;
  half?.drop();
  return (into) => {
    const there = seen(into) ? into : null;
    const away = window.innerHeight + 8;
    const to = there ? { page: boxOf(there), photo: boxOf(there) } : { page: { ...from.page, y: away }, photo: { ...from.photo, y: away + from.photo.y - from.page.y } };
    const scrim = make(bare ? "bk-card-bare" : "bk-card-dim");
    scrim.setAttribute("aria-hidden", "true");
    document.body.append(scrim);
    void move(scrim, [{ opacity: bare ? 0.7 : dimmed }, { opacity: 0 }], { ms: DUR.base, easing: ease("out"), fill: "both" }).then(() => scrim.remove());
    // Its place on the week is empty until it lands.
    if (there) there.style.opacity = "0";
    const card = fly(document.body, null, from, to, look.picture || !there ? look : lookOf(there), { ms: SHRINK_MS, paper: there ? PAPER_IN_MS : SHRINK_MS }, () => {
      if (there) there.style.opacity = "";
    });
    if (hidden) void move(card.photo.firstElementChild, [{ opacity: 0 }, { opacity: 1 }], { ms: 60, easing: "linear" });
  };
}
