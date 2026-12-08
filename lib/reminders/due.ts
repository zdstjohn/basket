import { z } from 'zod';
import { byTime, cleanDone, cleanPrep, clockMinutes as toMinutes, dinnerClock, type PrepItem } from '@/lib/domain/prep';
import { addDays } from '@/lib/week/format';
import { eveningMessage, openItems, timedMessage } from '@/lib/reminders/message';

export { openItems };

/*
 * What is due for one person right now. Pure: the cron route feeds it reminders_material's
 * rows and the current instant, then claims each key before sending.
 *
 * Evening summary: the evening before a dinner that has open prep, inside [E, E + 90) and
 * outside quiet hours. Timed: 30 minutes before an hours_before item's time, only when
 * neither that moment nor now is in quiet hours, so a reminder that fell in quiet hours is
 * never sent late. Each message's TTL ends before its moment passes and before the next quiet
 * hours start, so an offline phone is never handed a stale or late one. A message with under
 * a minute left is not sent at all: a 60-second floor would carry it past that end.
 */

export interface PrepDinner {
  weekMealId: string;
  mealId: string;
  date: string;
  name: string;
  prep: PrepItem[];
  prepDone: string[];
}
export interface Prefs {
  eveningOn: boolean;
  eveningTime: string;
  timedOn: boolean;
  quietStart: string;
  quietEnd: string;
}
export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface UserMaterial {
  userId: string;
  timeZone: string;
  dinnerTime: string;
  prefs: Prefs;
  subs: PushSub[];
  dinners: PrepDinner[];
}
export interface DueMessage {
  key: string;
  title: string;
  body: string;
  tag: string;
  ttlSeconds: number;
  urgency: 'normal' | 'high';
}

export const EVENING_LATE_MIN = 90;
export const TIMED_LEAD_MIN = 30;

const FALLBACK_ZONE = 'America/Los_Angeles';
const DAY_MIN = 1440;
const TTL_FLOOR = 60;

/* ---------------------------------------------------------------- parsing */

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const clock = z
  .string()
  .regex(CLOCK_RE)
  .transform((s) => s.slice(0, 5));

const dinnerSchema = z.object({
  week_meal_id: z.string().min(1),
  meal_id: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string(),
  prep: z.unknown().transform(cleanPrep),
  prep_done: z.unknown().transform(cleanDone),
});

const personSchema = z.object({
  user_id: z.string().min(1),
  time_zone: z.string(),
  dinner_time: z.unknown().transform(dinnerClock),
  prefs: z.object({
    evening_on: z.boolean(),
    evening_time: clock,
    timed_on: z.boolean(),
    quiet_start: clock,
    quiet_end: clock,
  }),
  subs: z.array(z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() })),
  dinners: z.array(z.unknown()),
});

/** reminders_material's rows; a malformed person is dropped and the rest kept, and so is a malformed dinner. */
export function parseMaterial(raw: unknown): UserMaterial[] {
  if (!Array.isArray(raw)) return [];
  const out: UserMaterial[] = [];
  for (const v of raw) {
    const r = personSchema.safeParse(v);
    if (!r.success) continue;
    const p = r.data;
    out.push({
      userId: p.user_id,
      timeZone: p.time_zone,
      dinnerTime: p.dinner_time,
      prefs: {
        eveningOn: p.prefs.evening_on,
        eveningTime: p.prefs.evening_time,
        timedOn: p.prefs.timed_on,
        quietStart: p.prefs.quiet_start,
        quietEnd: p.prefs.quiet_end,
      },
      subs: p.subs.map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth })),
      dinners: p.dinners.flatMap((raw) => {
        const d = dinnerSchema.safeParse(raw);
        if (!d.success) return [];
        return [
          {
            weekMealId: d.data.week_meal_id,
            mealId: d.data.meal_id,
            date: d.data.date,
            name: d.data.name,
            prep: d.data.prep,
            prepDone: d.data.prep_done,
          },
        ];
      }),
    });
  }
  return out;
}

/* ---------------------------------------------------------------- clocks */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return formatter(FALLBACK_ZONE);
    }
    formatters.set(timeZone, f);
  }
  return f;
}

/** The local wall clock at an instant, written as if it were UTC (ms). */
function wallOf(t: number, timeZone: string): number {
  const parts = formatter(timeZone).formatToParts(new Date(t));
  const g = (k: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
}

/** The instant of a local wall time (minutes may run past midnight). The earlier one when the clock repeats. */
function instantOf(date: string, minutes: number, timeZone: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  const before = wallOf(wall - 86_400_000, timeZone) - (wall - 86_400_000);
  const after = wallOf(wall + 86_400_000, timeZone) - (wall + 86_400_000);
  const fits = [wall - before, wall - after].filter((t) => wallOf(t, timeZone) === wall);
  // In a spring-forward gap the wall time never happens; the offset from before the change lands just after it.
  return fits.length > 0 ? Math.min(...fits) : wall - before;
}

export function localNow(now: Date, timeZone: string): { date: string; tomorrow: string; minutes: number } {
  const wall = new Date(wallOf(now.getTime(), timeZone));
  const date = wall.toISOString().slice(0, 10);
  return { date, tomorrow: addDays(date, 1), minutes: wall.getUTCHours() * 60 + wall.getUTCMinutes() };
}

/** Start inclusive, end exclusive, wraps midnight; start === end is never quiet. */
export function inQuiet(minutes: number, quietStart: string, quietEnd: string): boolean {
  const s = toMinutes(quietStart);
  const e = toMinutes(quietEnd);
  if (s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

/* ---------------------------------------------------------------- what is due */

/** Seconds from now to the earliest end, or null when under a minute is left (it is not sent). */
function ttlUntil(ends: number[], now: number): number | null {
  const s = Math.floor((Math.min(...ends) - now) / 1000);
  return s >= TTL_FLOOR ? s : null;
}

export function dueFor(u: UserMaterial, now: Date): DueMessage[] {
  const zone = u.timeZone;
  const at = localNow(now, zone);
  const m = at.minutes;
  const t = now.getTime();
  const dinnerTime = dinnerClock(u.dinnerTime);
  const { prefs } = u;
  const quiet = (x: number): boolean => inQuiet(x, prefs.quietStart, prefs.quietEnd);
  // The next time quiet hours start (none when they are off). Only asked outside quiet hours, so it is later today
  // or tomorrow.
  const nextQuiet: number[] = [];
  if (prefs.quietStart !== prefs.quietEnd) {
    const qs = toMinutes(prefs.quietStart);
    nextQuiet.push(instantOf(at.date, qs > m ? qs : qs + DAY_MIN, zone));
  }
  const out: DueMessage[] = [];

  if (prefs.eveningOn && !quiet(m)) {
    const e = toMinutes(prefs.eveningTime);
    const end = Math.min(e + EVENING_LATE_MIN, DAY_MIN);
    if (e <= m && m < end) {
      const ttlSeconds = ttlUntil([instantOf(at.date, end, zone), ...nextQuiet], t);
      for (const d of u.dinners) {
        if (ttlSeconds === null || d.date !== at.tomorrow) continue;
        const items = openItems(d);
        if (items.length === 0) continue;
        const key = `evening:${at.tomorrow}:${d.weekMealId}:${d.mealId}`;
        out.push({ key, tag: key, ...eveningMessage(d.name, items, dinnerTime), ttlSeconds, urgency: 'normal' });
      }
    }
  }

  if (prefs.timedOn) {
    for (const d of u.dinners) {
      if (d.date !== at.date) continue;
      for (const item of openItems(d)) {
        if (item.when !== 'hours_before') continue;
        const byClock = byTime(item, dinnerTime);
        if (byClock === null) continue;
        const by = toMinutes(byClock);
        const send = by - TIMED_LEAD_MIN;
        if (send < 0 || m < send || m >= by || quiet(send) || quiet(m)) continue;
        // Gone by its "by" time, and never delivered once quiet hours have started.
        const ttlSeconds = ttlUntil([instantOf(d.date, by, zone), ...nextQuiet], t);
        if (ttlSeconds === null) continue;
        const key = `timed:${d.date}:${d.weekMealId}:${d.mealId}:${item.id}`;
        out.push({ key, tag: key, ...timedMessage(d.name, item, dinnerTime), ttlSeconds, urgency: 'high' });
      }
    }
  }

  return out;
}
