import type { CSSProperties } from "react";

/*
 * The plum pill that slides to the chosen tab (Pantry shelf, owner asked for swap animations Dec 15).
 * Pure CSS positions, so the server paint is already right and nothing is measured: the tracks hold equal-width
 * items inside 4px of padding, and the side menu holds 44px rows 8px apart. The glide itself is `.bk-pill-slide`.
 */

/** Where the pill sits under item `index` of `count` equal items in a track with 4px padding (`p-1`, no gap). */
export function pillSlot(index: number, count: number): CSSProperties {
  const width = `calc((100% - 0.5rem) / ${count})`;
  if (index < 0) return { width, transform: "translateX(0%)", opacity: 0 };
  return { width, transform: `translateX(${index * 100}%)` };
}

/** Where the pill sits beside row `index` of the side menu (rows 2.75rem tall, 0.5rem apart). */
export function railSlot(index: number): CSSProperties {
  if (index < 0) return { transform: "translateY(calc(0 * 3.25rem))", opacity: 0 };
  return { transform: `translateY(calc(${index} * 3.25rem))` };
}
