import type { Day } from '@/lib/domain/weeks';
import { DAY_IDS, isDay } from '@/lib/week/format';

export const QUICK_MINUTES = 30;

export type BusyChoice = 'no' | 'week' | 'every';

/** Known days only, once each, in sun…sat order. Anything that is not an array gives []. */
export function cleanDays(v: unknown): Day[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set(v.filter(isDay));
  return DAY_IDS.filter((d) => seen.has(d));
}

/** Both lists together, cleaned. */
export function busyDays(every: unknown, thisWeek: unknown): Day[] {
  return cleanDays([...cleanDays(every), ...cleanDays(thisWeek)]);
}

/** 'every' wins when a day is in both. */
export function busyChoice(day: Day, every: Day[], thisWeek: Day[]): BusyChoice {
  if (every.includes(day)) return 'every';
  if (thisWeek.includes(day)) return 'week';
  return 'no';
}

export function withChoice(every: Day[], thisWeek: Day[], day: Day, choice: BusyChoice): { every: Day[]; thisWeek: Day[] } {
  const without = (l: Day[]): Day[] => l.filter((d) => d !== day);
  return {
    every: cleanDays(choice === 'every' ? [...every, day] : without(every)),
    thisWeek: cleanDays(choice === 'week' ? [...thisWeek, day] : without(thisWeek)),
  };
}

export type QuickReason = 'minutes' | 'slow_cooker' | 'no_cook' | 'make_ahead';

/** `method` is a plain string so this file does not wait for phase (a)'s CookMethod type. */
export function quickReason(f: { totalMinutes: number | null; method: string | null; makeAhead: boolean }): QuickReason | null {
  if (f.totalMinutes !== null && f.totalMinutes >= 1 && f.totalMinutes <= QUICK_MINUTES) return 'minutes';
  if (f.method === 'slow_cooker') return 'slow_cooker';
  // Nothing to cook is quick whatever the recipe says its time is (that time is often chilling or soaking).
  if (f.method === 'no_cook') return 'no_cook';
  if (f.makeAhead) return 'make_ahead';
  return null;
}

export function titleSaysMakeAhead(title: string): boolean {
  // Any dash (hyphen, non-breaking hyphen, en and em dashes, minus and their full-width forms) reads as a space.
  const t = title.toLowerCase().replace(/[\p{Pd}\u2212]/gu, ' ');
  return ['make ahead', 'overnight', 'freezer'].some((w) => t.includes(w));
}

export const QUICK_LABEL: Record<QuickReason, string | null> = {
  minutes: null,
  slow_cooker: 'Slow cooker',
  no_cook: 'No cooking',
  make_ahead: 'Make ahead',
};
