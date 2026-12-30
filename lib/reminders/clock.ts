// Clocks for the reminders, apart from due.ts so the week and Household can read them without what the server uses to check its rows.
import { clockMinutes as toMinutes } from '@/lib/domain/prep';
import { addDays } from '@/lib/week/format';

const FALLBACK_ZONE = 'America/Los_Angeles';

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
export function instantOf(date: string, minutes: number, timeZone: string): number {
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
