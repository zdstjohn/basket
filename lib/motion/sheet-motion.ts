/** From this width a sheet opens as a centred dialog instead of rising from the bottom (iPad portrait and up). */
export const WIDE_SHEET_QUERY = "(min-width: 768px)";

/** The panel's enter keyframes: a phone slides up; a bigger screen fades and settles; reduced motion only fades. */
export function sheetEnter(wide: boolean, reduced: boolean): Keyframe[] {
  if (reduced) return [{ opacity: 0 }, { opacity: 1 }];
  if (wide) return [{ opacity: 0, transform: "scale(0.98)" }, { opacity: 1, transform: "scale(1)" }];
  return [{ transform: "translateY(100%)" }, { transform: "translateY(0)" }];
}

/** The panel's exit keyframes from where it is now (`y` from a drag, its `height`, its current `opacity`). */
export function sheetExit(wide: boolean, reduced: boolean, at: { y: number; height: number; opacity: number }): Keyframe[] {
  if (reduced) {
    const t = `translateY(${at.y}px)`;
    return [{ opacity: at.opacity, transform: t }, { opacity: 0, transform: t }];
  }
  if (wide) return [{ opacity: at.opacity, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.98)" }];
  return [{ transform: `translateY(${at.y}px)` }, { transform: `translateY(${at.height}px)` }];
}
