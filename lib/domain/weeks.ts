export type Day = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

const DAYS: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Making a date formatter is slow on a phone, and every screen asks what day it is many times over: one is kept per time zone.
const calendars = new Map<string, Intl.DateTimeFormat>();

function calendarParts(timeZone: string, at: Date): { year: number; month: number; day: number } {
  let f = calendars.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
    calendars.set(timeZone, f);
  }
  const parts = f.formatToParts(at);
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function daysOfWeek(startDay: Day): Day[] {
  const start = DAYS.indexOf(startDay);
  return Array.from({ length: 7 }, (_, i) => DAYS[(start + i) % 7]);
}

/** YYYY-MM-DD of the most recent startDay on or before the local date of `now`. */
export function weekStartFor(now: Date, startDay: Day, timeZone: string): string {
  const { year, month, day } = calendarParts(timeZone, now);
  const local = Date.UTC(year, month - 1, day);
  const dow = new Date(local).getUTCDay();
  const back = (dow - DAYS.indexOf(startDay) + 7) % 7;
  return new Date(local - back * 86_400_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD of `day` in the week that starts on `weekStart` (whatever weekday that is). */
export function dinnerDate(weekStart: string, day: Day): string {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const offset = (DAYS.indexOf(day) - start.getUTCDay() + 7) % 7;
  return new Date(start.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD of the calendar date in `timeZone` at `now`. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const { year, month, day } = calendarParts(timeZone, now);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${year}-${two(month)}-${two(day)}`;
}
