import type { CSSProperties } from "react";

/*
 * The plum pill that slides to the chosen tab (Pantry shelf, owner asked for swap animations Dec 15).
 * Pure CSS positions, so the server paint is already right and nothing is measured: the tracks hold equal-width
 * items inside 4px of padding. The glide itself is `.bk-pill-slide`.
 */

/** Where the pill sits under item `index` of `count` equal items in a track with 4px padding (`p-1`, no gap). */
export function pillSlot(index: number, count: number): CSSProperties {
  const width = `calc((100% - 0.5rem) / ${count})`;
  if (index < 0) return { width, transform: "translateX(0%)", opacity: 0 };
  return { width, transform: `translateX(${index * 100}%)` };
}
