import { byTime, clockMinutes as toMinutes, clockWords, dinnerClock, type PrepItem } from '@/lib/domain/prep';
import type { PrepDinner } from '@/lib/reminders/due';

/*
 * The words a reminder uses. A message can show on a lock screen, so it carries only the
 * dinner's name, the thing to do and a time: never a person's name, age, allergy or
 * anything about the kids. Nothing nags: no counts, no streaks, no "nothing to do".
 */

const TITLE_MAX = 80;
const BODY_MAX = 180;

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** "a", "a and b", "a, b and c". */
function listOf(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Items with a time of their own, earliest first; the order they came in when equal. */
function timedOf(items: PrepItem[], dinnerTime: string): { item: PrepItem; by: string }[] {
  return items
    .map((item, i) => ({ item, by: byTime(item, dinnerTime), i }))
    .filter((x): x is { item: PrepItem; by: string; i: number } => x.by !== null)
    .sort((a, b) => toMinutes(a.by) - toMinutes(b.by) || a.i - b.i)
    .map(({ item, by }) => ({ item, by }));
}

export function eveningMessage(name: string, items: PrepItem[], dinnerTime: string): { title: string; body: string } {
  const dt = dinnerClock(dinnerTime);
  const tonight = items.filter((p) => byTime(p, dt) === null).map((p) => lowerFirst(p.text));
  const tomorrow = timedOf(items, dt).map(({ item, by }) => `${lowerFirst(item.text)} by ${clockWords(by)}`);
  const parts: string[] = [];
  if (tonight.length > 0) parts.push(`Tonight: ${listOf(tonight)}.`);
  if (tomorrow.length > 0) parts.push(`Tomorrow: ${listOf(tomorrow)}.`);
  return { title: `Tomorrow: ${name}`, body: parts.join(' ') };
}

export function timedMessage(name: string, item: PrepItem, dinnerTime: string): { title: string; body: string } {
  const by = byTime(item, dinnerClock(dinnerTime));
  return { title: by === null ? item.text : `${item.text} by ${clockWords(by)}`, body: `For tonight’s ${name}.` };
}

export function testMessage(): { title: string; body: string } {
  return { title: 'Reminders are on', body: 'Basket will tell you the evening before when a dinner needs a head start.' };
}

/** Cut at a word to at most `max` characters, ending in "…"; a single long word is cut where it stands. */
function cut(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  const room = t.slice(0, max - 1);
  const sp = room.lastIndexOf(' ');
  return `${(sp > 0 ? room.slice(0, sp) : room).trimEnd()}…`;
}

/** The declarative web push body (RFC 8030 magic 8030). */
export function pushPayload(m: { title: string; body: string; tag: string }, origin: string): string {
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: cut(m.title, TITLE_MAX),
      body: cut(m.body, BODY_MAX),
      navigate: `${origin}/week`,
      tag: m.tag,
      silent: false,
    },
  });
}

/* ---------------------------------------------------------------- This week's card */

export interface CardRow {
  key: string;
  weekMealId: string;
  itemId: string;
  when: string;
  soon: boolean;
  what: string;
  forMeal: string;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const weekday = (ymd: string): string => WEEKDAY.format(new Date(`${ymd}T00:00:00Z`));

/** A dinner's items that are on and not done yet. */
export function openItems(d: Pick<PrepDinner, 'prep' | 'prepDone'>): PrepItem[] {
  return d.prep.filter((p) => p.on && !d.prepDone.includes(p.id));
}
const open = openItems;

export function cardRows(
  dinners: PrepDinner[],
  at: { date: string; tomorrow: string; minutes: number },
  dinnerTime: string,
): CardRow[] {
  const dt = dinnerClock(dinnerTime);
  // group: 0 = plain "Today", 1 = "Today by …", 2 = "Tonight", 3 = "Tomorrow by …"
  const rows: { row: CardRow; group: number; t: number; i: number }[] = [];
  const add = (d: PrepDinner, p: PrepItem, when: string, soon: boolean, forMeal: string, group: number, t: number): void => {
    rows.push({
      row: { key: `${d.weekMealId}:${p.id}`, weekMealId: d.weekMealId, itemId: p.id, when, soon, what: p.text, forMeal },
      group,
      t,
      i: rows.length,
    });
  };
  const beforeDinner = at.minutes < toMinutes(dt);

  for (const d of dinners) {
    if (d.date === at.date && beforeDinner) {
      for (const p of open(d)) {
        const by = byTime(p, dt);
        const forMeal = `For tonight’s ${d.name}`;
        if (by === null) add(d, p, 'Today', true, forMeal, 0, 0);
        else add(d, p, `Today by ${clockWords(by)}`, true, forMeal, 1, toMinutes(by));
      }
    } else if (d.date === at.tomorrow) {
      const forMeal = `For ${weekday(d.date)}’s ${d.name}`;
      for (const p of open(d)) {
        const by = byTime(p, dt);
        if (by === null) add(d, p, 'Tonight', true, forMeal, 2, 0);
        else add(d, p, `Tomorrow by ${clockWords(by)}`, false, forMeal, 3, toMinutes(by));
      }
    }
  }
  return rows.sort((a, b) => a.group - b.group || a.t - b.t || a.i - b.i).map((r) => r.row);
}
