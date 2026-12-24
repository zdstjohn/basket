// Which week a screen is on. The address carries next week's first date (?week=2026-12-27), never the word "next":
// a tab left open over the weekend then simply shows the right week, because on Sunday that date is this week.
import { weekStartFor, type Day } from '@/lib/domain/weeks';
import { addDays } from '@/lib/week/format';

/** The two parts of a household that say when its week starts. */
export interface WeekClock {
  week_start: string;
  time_zone: string;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The date in the address, or null when there is none (or it isn't one). */
export function parsePick(v: unknown): string | null {
  if (typeof v !== 'string' || !YMD.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : v;
}

export const thisWeekStart = (h: WeekClock, now: Date = new Date()): string => weekStartFor(now, h.week_start as Day, h.time_zone);
export const nextWeekStart = (h: WeekClock, now: Date = new Date()): string => addDays(thisWeekStart(h, now), 7);

/** The first date of the week to show: next week when the address picks exactly that week, otherwise this week. */
export function weekStartOf(pick: string | null, h: WeekClock, now: Date = new Date()): string {
  const next = nextWeekStart(h, now);
  return pick === next ? next : thisWeekStart(h, now);
}

export const isNextWeek = (weekStart: string, h: WeekClock, now: Date = new Date()): boolean => weekStart === nextWeekStart(h, now);

/** `href` on the picked week: this week's addresses stay as they are. */
export function withWeek(href: string, pick: string | null): string {
  if (!pick) return href;
  const [path, query = ''] = href.split('?');
  const q = new URLSearchParams(query);
  q.set('week', pick);
  return `${path}?${q.toString()}`;
}

const NEXT_WORDS: Record<string, string> = {
  'this week': 'next week',
  'last week': 'this week',
  'next week': 'the week after',
};

/** A sentence written for this week, said about the week on screen: on next week, "this week" is "next week" and "last week" is "this week"; "this Tuesday" is "next Tuesday". */
export function sayWeek(text: string, next: boolean): string {
  if (!next) return text;
  return text
    .replace(/\b(this|last|next) week\b/gi, (w) => {
      const to = NEXT_WORDS[w.toLowerCase()];
      return /^[A-Z]/.test(w) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
    })
    .replace(/\b(T|t)his (?=(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day)/g, (_, t: string) => (t === 'T' ? 'Next ' : 'next '));
}
