import type { Day } from '@/lib/domain/weeks';

/** A structural type, so the domain never imports lib/db; a WeekMeal row fits it. */
export interface Night {
  id: string;
  day: string;
  slot: string;
  meal_id: string;
  servings_override: number | null;
  leftover_of?: string | null;
}

/** How many nights after the cooking night a leftovers night may sit. */
export const KEEP_DAYS = 4;

const round1 = (n: number): number => Math.round(n * 10) / 10;

export const isLeftover = (n: Night): boolean => !!n.leftover_of;

/** The rows that buy food. The one place that decides it. */
export function cookedNights<T extends Night>(rows: T[]): T[] {
  return rows.filter((r) => !isLeftover(r));
}

export function leftoverFor<T extends Night>(rows: T[], cookId: string): T | null {
  return rows.find((r) => r.leftover_of === cookId) ?? null;
}

/** null when the cooking row is not in `rows`. */
export function cookNightOf<T extends Night>(rows: T[], leftover: T): T | null {
  if (!leftover.leftover_of) return null;
  return rows.find((r) => r.id === leftover.leftover_of) ?? null;
}

export function doubleServings(base: number): number {
  return round1(2 * base);
}

export type CookState =
  | { kind: 'usual' }
  | { kind: 'double'; night: Day | null }
  | { kind: 'extra'; servings: number };

export function cookState(row: Night, rows: Night[], base: number): CookState {
  const o = row.servings_override;
  // With nobody in the household there is nothing to double: never "double".
  const left = base > 0 ? leftoverFor(rows, row.id) : null;
  if (left) return { kind: 'double', night: left.day as Day };
  if (o === null || o <= base + 0.05) return { kind: 'usual' };
  if (base > 0 && Math.abs(o - 2 * base) <= 0.06) return { kind: 'double', night: null };
  return { kind: 'extra', servings: round1(o - base) };
}

export interface NightChoice {
  day: Day;
  daysLater: number;
  taken: 'dinner' | 'leftovers' | null;
  takenMealId: string | null;
  busy: boolean;
  current: boolean;
}

export function nightChoices(o: { cookDay: Day; slot: string; weekDays: Day[]; rows: Night[]; busy: Day[]; cookId: string }): NightChoice[] {
  const from = o.weekDays.indexOf(o.cookDay);
  if (from < 0) return [];
  const out: NightChoice[] = [];
  for (let i = from + 1; i < o.weekDays.length && i - from <= KEEP_DAYS; i++) {
    const day = o.weekDays[i];
    const here = o.rows.filter((r) => r.day === day && r.slot === o.slot);
    const current = here.some((r) => r.leftover_of === o.cookId);
    const others = here.filter((r) => r.leftover_of !== o.cookId);
    const holder = others.find((r) => !isLeftover(r)) ?? others[0] ?? null;
    out.push({
      day,
      daysLater: i - from,
      taken: current ? null : holder ? (isLeftover(holder) ? 'leftovers' : 'dinner') : null,
      takenMealId: !current && holder ? holder.meal_id : null,
      busy: o.busy.includes(day),
      current,
    });
  }
  return out;
}

/** The current night; else the first free busy night; else the first free night; else null ("No set night"). */
export function defaultChoice(choices: NightChoice[]): Day | null {
  const current = choices.find((c) => c.current);
  if (current) return current.day;
  const free = choices.filter((c) => c.taken === null);
  return (free.find((c) => c.busy) ?? free[0])?.day ?? null;
}

export function laterWords(daysLater: number): string {
  return daysLater === 1 ? 'The next night' : `${daysLater} days later`;
}

/** A night a dinner could move to. `why` says what is in the way; null when it is free. */
export interface MoveChoice {
  day: Day;
  why: null | 'dinner' | 'leftovers' | 'after_leftovers' | 'too_early';
  takenMealId: string | null;
  busy: boolean;
}

/**
 * The other nights of the week, from `from` (tonight) on, that a planned dinner could move to. Its own leftovers night must
 * stay after it, and within the days leftovers keep.
 */
export function moveChoices(o: { row: Night; weekDays: Day[]; rows: Night[]; busy: Day[]; from: Day | null }): MoveChoice[] {
  const start = o.from === null ? 0 : Math.max(0, o.weekDays.indexOf(o.from));
  const left = leftoverFor(o.rows, o.row.id);
  const leftAt = left ? o.weekDays.indexOf(left.day as Day) : -1;
  return o.weekDays.flatMap((day, i): MoveChoice[] => {
    if (i < start || day === o.row.day) return [];
    const here = o.rows.find((r) => r.day === day && r.slot === o.row.slot) ?? null;
    const why = here ? (isLeftover(here) ? 'leftovers' : 'dinner') : left && i > leftAt ? 'after_leftovers' : left && leftAt - i > KEEP_DAYS ? 'too_early' : null;
    return [{ day, why, takenMealId: here?.meal_id ?? null, busy: o.busy.includes(day) }];
  });
}
