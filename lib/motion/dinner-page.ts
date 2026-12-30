import { DUR } from "./motion";
import { boxOf, breaksOf, ease, move, rise, seen, still, writeAll, type Box } from "./moves";

/*
 * Stepping into a dinner. The page opens out of its photo as a card (page-card.ts); this is what is written on it: the
 * name travels from the week to the top of its page, and what you need writes itself, line by line.
 */

/** Lines past this many are simply there: by then the eye has moved on, and each one is work. */
const MOST_LINES = 8;

export type NameAt = { el: HTMLElement; box: Box; size: number; breaks: string[] } | null;

const sizeOf = (el: Element): number => parseFloat(getComputedStyle(el).fontSize) || 16;

/** Where the tapped dinner's name is on the week, read at the tap: from its row, or from under tonight's photo. */
export function nameAt(tapped: HTMLElement | null): NameAt {
  if (still() || !tapped) return null;
  const el = tapped.dataset.testid === "tonight-photo" ? document.querySelector<HTMLElement>('[data-testid="tonight-name"]') : tapped.querySelector<HTMLElement>("[data-row-name]");
  if (!seen(el)) return null;
  return { el, box: boxOf(el), size: sizeOf(el), breaks: breaksOf(el) };
}

/** The page's words wait until the week is bare paper under them, or on a larger screen until the card is all but there. */
const WORDS_AFTER = { page: 130, dialog: 260 };

/** Shows the week's own name again, if it is still stepping aside. */
let nameBack = () => {};
/** Called when the page closes, however far it had got. */
export const leavePage = (): void => nameBack();

/** Called as the page appears on its card, before it is painted. */
export function arrivePage(from: NameAt): void {
  if (still()) return;
  const panel = document.querySelector<HTMLElement>('dialog[open] [data-testid="sheet-panel"]');
  const name = panel?.querySelector<HTMLElement>("[data-page-name]");
  if (!panel || !name) return;
  const to = boxOf(name);
  // The name goes from one place to the other only where the page fills the screen and it breaks the same way in both.
  const fills = panel.offsetWidth >= window.innerWidth;
  const after = fills ? WORDS_AFTER.page : WORDS_AFTER.dialog;
  const scale = from ? from.size / sizeOf(name) : 1;
  const travels = from && fills && from.breaks.length > 0 && from.breaks.join("\n") === breaksOf(name).join("\n");
  const head = name.parentElement;
  const buttons = panel.querySelector("[data-sheet-photo]")?.nextElementSibling;
  // Everything on the page but its photo, which is the card's, and its name.
  const words = [buttons, ...(head?.children ?? []), ...(head?.parentElement?.children ?? []), panel.querySelector('[data-testid="sheet-footer"]')].filter((el): el is Element => !!el && el !== name && el !== head && seen(el));
  const rows = [...panel.querySelectorAll<HTMLElement>("[data-writes]")].filter(seen).slice(0, MOST_LINES);

  if (from && travels) {
    name.style.transformOrigin = "0 0";
    // One name: the week's steps aside for the one that is leaving it.
    const own = from.el;
    own.style.visibility = "hidden";
    nameBack = () => {
      own.style.visibility = "";
      nameBack = () => {};
    };
    const back = nameBack;
    void move(name, [{ transform: `translate(${from.box.x - to.x}px, ${from.box.y - to.y}px) scale(${scale})` }, { transform: "none" }], { ms: DUR.slow + 60 }).then(() => {
      name.style.transformOrigin = "";
      if (nameBack === back) back();
    });
  } else {
    void rise(name, { delay: after + 10 });
  }
  // What is under the name waits until it has passed.
  for (const el of words) void move(el, [{ opacity: 0 }, { opacity: 1 }], { ms: 180, delay: travels && el !== buttons ? after + 40 : after, easing: ease("out") });
  writeAll(rows.map((row, n) => ({ row, delay: after + 70 + n * 38 })));
}
