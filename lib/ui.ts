// Shared Tailwind class strings. Focus rings come from the global :focus-visible rule in globals.css.

/** The screen's one main action: 52 px tall, filled accent. */
export const mainAction =
  "flex min-h-13 w-full items-center justify-center rounded-pill bg-accent px-6 text-center text-item text-on-accent no-underline active:bg-accent-press bk-press";

/** Cook mode's main action: as mainAction, and 72 px tall on a propped iPad or a laptop, read from further away. */
export const cookAction =
  "flex min-h-13 w-full items-center justify-center rounded-pill wide:min-h-18 bg-accent px-4 text-center text-item text-on-accent no-underline active:bg-accent-press bk-press";

/** Cook mode's Back: as ghostButton, at the height of the action beside it. */
export const cookBack =
  "inline-flex min-h-13 w-[110px] shrink-0 items-center justify-center rounded-pill ring-[1.5px] ring-inset ring-ink bg-transparent px-3 py-2 text-center text-body font-semibold text-ink no-underline bk-press";

/** A quieter action beside or under the main one. Wraps rather than clips. */
export const ghostButton =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-pill ring-[1.5px] ring-inset ring-ink bg-transparent px-4 py-2 text-center text-body font-semibold text-ink no-underline bk-press";

/** A ghost button whose words are in the error color: a destructive step. */
export const dangerGhost =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-pill ring-[1.5px] ring-inset ring-ink bg-transparent px-4 py-2 text-center text-body font-semibold text-error no-underline bk-press";

/** A minor action beside a ghost one: the same shape with a hairline edge. */
export const softButton =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-pill ring-[1.5px] ring-inset ring-line bg-transparent px-4 py-2 text-center text-body font-semibold text-ink no-underline bk-press";

/** An action written as underlined words: Swap, Match them, Paste a recipe. */
export const textAction =
  "inline-flex min-h-11 min-w-11 items-center justify-center text-body font-semibold text-accent underline underline-offset-4 bk-press";

/** A round button that sits on a photo: solid, so its icon never fights the food. 44 px however large the text is, as its icon is, so it stays off the words beside it. */
export const photoButton =
  "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-ground text-ink no-underline bk-press bk-press-icon";

/** Added to an IconButton in a row: the round outlined "+". */
export const roundButton = "shrink-0 rounded-full! ring-[1.5px] ring-inset ring-ink";

/** The one filled "+" on a screen. */
export const roundButtonSolid = "min-h-12! min-w-12! shrink-0 rounded-full! bg-accent text-on-accent!";

/** A way out: ink, semibold, a chevron after it. */
export const quietLink =
  "inline-flex min-h-11 items-center gap-0.5 text-small font-semibold text-ink no-underline";

/** The words of a tab bar: 44 px tall, centered, with a 3 px line under the chosen one (its color is added by the caller). */
export const tabWord =
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap border-y-[3px] border-t-transparent text-small font-semibold";

/** Where a thing begins on the dinner timeline: a ring on its dish's line. */
export const laneDot = "size-[14px] rounded-full border-[2.5px] border-accent bg-ground";

/** The box a dish is searched in: 50 px tall with an ink edge, as it leads its screen. */
export const searchInput =
  "min-h-[50px] w-full rounded-md ring-[1.5px] ring-inset ring-ink bg-surface px-[var(--bk-photo-gap)] text-body text-ink";

export const textInput =
  "min-h-12 w-full rounded-md border border-line-strong bg-surface px-4 text-body text-ink";

/** The top of a full screen that has its own sticky bar: clears the status bar and notch. */
export const screenTop = "pt-[var(--bk-safe-top)]";

/** The same inset for round buttons over a photo that runs up under the status bar. */
export const photoTop = "pt-[calc(var(--bk-safe-top)+8px)]";

/** The class both pinned bars carry, so a toast can find the bar and rise above it. */
export const BAR_CLASS = "bk-bar";

/** The toast's bottom edge: above the nav, above any pinned bar (--bk-bar-h, 0px when none), then 8 px of air. */
export const toastBottom =
  "bottom-[calc(var(--bk-nav-h)+var(--bk-bar-h,0px)+8px)]";

/** The --bk-bar-h value for a pinned bar of this height; no bar (or an unmeasured one) lifts nothing. */
export function barLift(height: number | null | undefined): string {
  return height && height > 0 ? `${Math.ceil(height)}px` : "0px";
}

/** A bar pinned just above the bottom nav; on a laptop, where the menu is on top, at the very bottom. */
export const barAboveNav =
  "bk-bar sticky bottom-[calc(var(--bk-nav-h)+var(--bk-unpin))] z-10 bg-ground bk-gutter pt-3 pb-3 shadow-[inset_0_1px_0_var(--bk-line)] wide:bottom-[var(--bk-unpin)] wide:pb-[calc(var(--bk-nav-h)+12px)]";

/** The same bar on a full screen with no bottom nav. */
export const barBottom =
  "bk-bar sticky bottom-[var(--bk-unpin)] z-10 bg-ground bk-gutter pt-3 pb-[calc(var(--bk-safe-bottom)+8px)] shadow-[inset_0_1px_0_var(--bk-line)]";

/** The end of a full screen with no bottom nav and no pinned bar: clears the home indicator, then 32 px of air. */
export const screenEnd = "pb-[calc(var(--bk-safe-bottom)+32px)]";

/** The end of a screen that fills the phone exactly: clears the home indicator, then 16 px of air. */
export const fullEnd = "pb-[calc(var(--bk-safe-bottom)+16px)]";

/**
 * screenEnd as a margin, for a full screen that fills the page itself (flex-1): the same air, but outside its box, so the
 * stretched box stops above the home indicator instead of reaching under it.
 */
export const screenEndOutside = "mb-[calc(var(--bk-safe-bottom)+32px)]";

/** Dinners as cards, two across; one when large text would break their names. The caller adds the wider screens' columns. */
export const cardColumns = "grid grid-cols-[repeat(auto-fill,minmax(max(8rem,34%),1fr))]";

/** The round check on a picked photo. */
export const pickBadge =
  "absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-accent text-on-accent transition-[opacity,scale] duration-[var(--bk-dur-settle)] ease-[var(--bk-spring-settle)] motion-reduce:transition-none";
