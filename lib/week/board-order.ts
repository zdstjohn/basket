import type { Day } from "@/lib/domain/weeks";

export interface Board {
  /** The night shown as the big hero above the board, or null. */
  hero: Day | null;
  /** The board's nights, in the order they are laid out. */
  cells: Day[];
  /** The one night that spans the whole row (tonight on a phone, when it is not the hero), or null. */
  fullWidth: Day | null;
}

/**
 * How This week lays out its nights. A phone: tonight first (as the hero when it has one, else spanning the row),
 * then the rest in week order. A laptop or iPad landscape (`wide`): the whole week in one row, in calendar order, with
 * no hero; tonight is marked on its tile instead.
 */
export function boardOrder(days: Day[], tonight: Day | null, heroDay: Day | null, wide: boolean): Board {
  if (wide) return { hero: null, cells: [...days], fullWidth: null };
  if (heroDay) return { hero: heroDay, cells: days.filter((d) => d !== heroDay), fullWidth: null };
  if (tonight && days.includes(tonight)) return { hero: null, cells: [tonight, ...days.filter((d) => d !== tonight)], fullWidth: tonight };
  return { hero: null, cells: [...days], fullWidth: null };
}
