import { ease, still } from "./moves";

/*
 * Going from one screen to another turns a leaf: the screen you leave slides off and the new one is already lying under
 * it, whole and standing still. The leaf is the old screen's own elements, let go by React and kept for half a second, so
 * nothing is drawn twice and nothing has to be photographed. The bottom bar stays where it is.
 */

/** The tabs from left to right. A screen of its own belongs to the tab it opens from, one step deeper. */
const TABS = ["/week", "/favorites", "/list", "/household"];
/** Cook mode opens from a dinner. */
const place = (path: string): { tab: number; deep: boolean } => {
  const tab = TABS.findIndex((t) => path === t || path.startsWith(`${t}/`));
  return tab < 0 ? { tab: 0, deep: true } : { tab, deep: path !== TABS[tab] };
};

/** Which way the leaf goes: 1 to the left (onward), -1 to the right (back). */
export function turnWay(from: string, to: string): 1 | -1 {
  const a = place(from);
  const b = place(to);
  if (a.deep !== b.deep) return b.deep ? 1 : -1;
  return b.tab < a.tab ? -1 : 1;
}

/** From one tab to another, neither of them a screen of its own. */
export const betweenTabs = (from: string, to: string): boolean => !place(from).deep && !place(to).deep;

/** Something on the screen, not further down it or in a closed section, is still on its way. */
function waiting(main: HTMLElement): boolean {
  for (const el of main.querySelectorAll<HTMLElement>("[data-waiting]")) {
    const seen = el.checkVisibility?.() ?? true;
    if (seen && el.getBoundingClientRect().top < window.innerHeight) return true;
  }
  return false;
}

let hushedAt = -Infinity;
/** Called at a tap whose own photos already carry the eye to the next screen (the week hopping into the list, a plan
    laid on its days): the leaf then only fades, so two things never travel at once. */
export function hushTurn(): void {
  hushedAt = performance.now();
}

let jumpedAt = -Infinity;
/** The browser already moved the pages itself (a swipe back on an iPhone). */
export function noteBrowserTurn(e: PopStateEvent): void {
  if ((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition) jumpedAt = performance.now();
}

const TURN_MS = 460;
/** Between two tabs, which is done all day: quicker. */
const TAB_MS = 280;
const FADE_MS = 180;
/** A screen still fetching its words gets this long under the old one, so what is uncovered is the page and not its grey lines. */
const WAIT_MS = 200;

export type Leaf = {
  from: string;
  nodes: ChildNode[];
  /** The page around the old screen, as empty copies: the same column, the same widths. */
  shell: HTMLElement;
  main: HTMLElement;
  scroll: number;
  /** Boxes inside it that were scrolled themselves (a sheet, a row of tabs). */
  inner: [Element, number, number][];
  sheet: boolean;
  bar: boolean;
  quiet: boolean;
};

const barShown = (): HTMLElement | null => {
  const nav = document.querySelector<HTMLElement>("[data-bottom-bar]");
  return nav && nav.offsetHeight > 0 ? nav : null;
};

/** Called just before the old screen is taken off the page. Keeps hold of it; changes nothing. */
export function lift(main: HTMLElement, from: string): Leaf | null {
  if (still() || document.visibilityState !== "visible" || performance.now() - jumpedAt < 1000) return null;
  const column = main.parentElement;
  const shell = column?.parentElement;
  if (!column || !shell) return null;
  const outer = shell.cloneNode(false) as HTMLElement;
  const col = column.cloneNode(false) as HTMLElement;
  // Not a second <main>: there is one on the page, the new screen's.
  const own = document.createElement("div");
  own.className = main.className;
  outer.append(col);
  for (const el of column.children) {
    if (el === main) col.append(own);
    else if (el.tagName === "NAV") col.append(el.cloneNode(true));
  }
  const inner = [...main.querySelectorAll('[data-testid="sheet-scroll"], [data-scroll-x], .bk-scroll-x')].flatMap((el): [Element, number, number][] =>
    el.scrollTop || el.scrollLeft ? [[el, el.scrollLeft, el.scrollTop]] : [],
  );
  return {
    from,
    nodes: [...main.childNodes],
    shell: outer,
    main: own,
    scroll: window.scrollY,
    inner,
    sheet: main.querySelector("dialog[open]") !== null,
    bar: barShown() !== null,
    quiet: performance.now() - hushedAt < 6000,
  };
}

let last: (() => void) | null = null;

/** Called once the new screen is on the page, before it is painted. */
export function turn(leaf: Leaf | null, main: HTMLElement, to: string): void {
  hushedAt = -Infinity;
  last?.();
  if (!leaf || leaf.nodes.length === 0) return;
  const over = document.createElement("div");
  over.className = "bk-turn";
  over.setAttribute("aria-hidden", "true");
  over.inert = true;
  // Between two tabs the bar at the bottom stays put, above the leaf. A sheet, or a screen with no bar, covers it.
  const bar = barShown();
  if (!leaf.sheet && leaf.bar && bar) over.dataset.under = "";
  const scroller = document.createElement("div");
  scroller.className = "bk-turn-page";
  leaf.main.append(...leaf.nodes);
  // The old screen can no longer be found by name: only the new one is on the page.
  for (const el of leaf.shell.querySelectorAll("[id], [data-testid], [data-flip-key]")) {
    el.removeAttribute("id");
    el.removeAttribute("data-testid");
    el.removeAttribute("data-flip-key");
  }
  scroller.append(leaf.shell);
  over.append(scroller);
  document.body.append(over);
  scroller.scrollTop = leaf.scroll;
  for (const [el, x, y] of leaf.inner) {
    el.scrollLeft = x;
    el.scrollTop = y;
  }

  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    over.remove();
    if (last === end) last = null;
  };
  last = end;
  const way = turnWay(leaf.from, to);
  const go = () => {
    if (ended) return;
    over.dataset.going = "";
    const frames = leaf.quiet ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "none" }, { transform: `translateX(${-way * 100}%)` }];
    const options: KeyframeAnimationOptions = { duration: leaf.quiet ? FADE_MS : betweenTabs(leaf.from, to) ? TAB_MS : TURN_MS, fill: "forwards" };
    let a: Animation;
    try {
      a = over.animate(frames, { ...options, easing: leaf.quiet ? "linear" : ease("snap") });
    } catch {
      a = over.animate(frames, { ...options, easing: "ease-out" });
    }
    a.finished.then(end, end);
    // A phone that never runs the animation (put away in the middle of it) is not left with the old screen on top.
    setTimeout(end, TURN_MS + 400);
  };
  const started = performance.now();
  const look = () => {
    if (ended) return;
    if (waiting(main) && performance.now() - started < WAIT_MS) requestAnimationFrame(look);
    else go();
  };
  if (waiting(main)) {
    // Put away in the middle of a wait, a phone draws no frames.
    setTimeout(() => !over.dataset.going && go(), WAIT_MS + 200);
    requestAnimationFrame(look);
  } else go();
}
