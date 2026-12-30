import { boxOf, hop, move, pictureIn, rise, riseAll, seen, still, tabFor, writeAll } from "./moves";
import { DUR } from "./motion";
import { hushTurn } from "./page-turn";
import { tick } from "./haptics";

/*
 * Build shopping list: the week's dinners hop into the List tab while the list opens, and it writes itself aisle by
 * aisle. The link is an ordinary link: the hop never holds it up.
 */

let sentAt = 0;
/** A list that takes longer than this to open is simply there. */
const FRESH_MS = 5000;
/** As many lines as show on a phone; an iPad or a laptop shows more, and has the power for them. Any past that are simply there. */
const mostLines = (): number => (window.innerWidth < 700 ? 12 : 26);

/** Called at the tap. The small photos on show hop; with none on show, the big one does. */
export function sendToList(): void {
  if (still()) return;
  sentAt = Date.now();
  hushTurn();
  const tab = tabFor("/list");
  if (!tab) return;
  const pick = (q: string) => [...document.querySelectorAll(q)].filter((f) => seen(f) && pictureIn(f));
  let from = pick('[data-testid="day-strip"] [data-photo-state="ready"]');
  if (from.length === 0) from = pick('[data-testid^="day-row-"] [data-photo-state="ready"]');
  const to = boxOf(tab);
  from
    .slice(0, 7)
    .map((f) => ({ src: pictureIn(f)!, box: boxOf(f) }))
    .forEach(({ src, box }, i) => void hop(src, box, tab, i * 60, to));
  if (from.length > 0) setTimeout(() => tick(), 520);
}

/** Called once the list is on the page, before it is painted. Writes it only when it was just built. */
export function writeList(root: HTMLElement | null): void {
  const fresh = Date.now() - sentAt < FRESH_MS;
  sentAt = 0;
  if (!root || !fresh || still()) return;
  // On a laptop the aisles stand side by side, so one below the fold does not mean the next one is too.
  const lines = [...root.querySelectorAll<HTMLElement>('[data-flip-key^="aisle:"], [data-testid="list-row"]')].filter(seen).slice(0, mostLines()).map((el, n) => ({ el, delay: 60 + n * 34 }));
  void riseAll(lines.filter(({ el }) => el.dataset.testid !== "list-row"));
  writeAll(lines.flatMap(({ el, delay }) => (el.dataset.testid === "list-row" ? [{ row: el, delay }] : [])));
}

/** The list is finished while someone is looking at it: the words rise, and once they are read the week's photos come up in their frames. */
export function finishList(root: HTMLElement | null, photos: boolean): void {
  if (!root || still()) return;
  if (!photos) {
    void rise(root.querySelector<HTMLElement>("[data-done-words]"), { delay: 120 });
    tick();
    setTimeout(() => tick(), 160);
    return;
  }
  root.querySelectorAll<HTMLElement>("[data-photo-state] > img").forEach((img, i) => {
    void move(img, [{ transform: "translateY(101%)" }, { transform: "none" }], { ms: DUR.settle, delay: 60 + i * 55 });
  });
}
