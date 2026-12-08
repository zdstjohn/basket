import { formatMinutes } from '@/lib/week/format';

// Pure: times found in a step's text, and the timer arithmetic. No React, Next or database here.
// A timer is kept by its end time (a clock reading), so it stays right through a reload or a sleeping phone.

export interface FoundTime {
  seconds: number;
  label: string;
  at: number;
}

const FRACTIONS: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const FRAC = '[¼½¾⅓⅔]';
// "1 1/2", "1½", "3/4", "2.5", "20", "½"
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\s*${FRAC}|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|${FRAC})`;
const UNIT = '(seconds?|secs?|minutes?|mins?|hours?|hrs?)(?![\\p{L}])';
const WORD = '(?:half an|an|a|one)';
const RANGE = '(?:\\s*(?:to|or|-|–)\\s*' + NUM + ')?';

// Group 1: a number (with an optional range tail), group 2: its unit. Group 3: a word-number before minute/hour.
const TIME = new RegExp(
  `(?<![\\p{L}\\d./])(?:(${NUM})${RANGE}\\s*${UNIT}|(${WORD})\\s+(minute|hour)(?![\\p{L}]))`,
  'giu',
);
const TAIL = new RegExp(
  `\\s*(?:,?\\s*and\\s+)?\\s*(?:(a half)(?![\\p{L}])|(${NUM})\\s*(minutes?|mins?)(?![\\p{L}]))`,
  'iuy',
);

function numberValue(raw: string): number {
  const s = raw.trim();
  const mixedFrac = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (mixedFrac) return Number(mixedFrac[1]) + Number(mixedFrac[2]) / Number(mixedFrac[3]);
  const mixedChar = new RegExp(`^(\\d+)\\s*(${FRAC})$`).exec(s);
  if (mixedChar) return Number(mixedChar[1]) + FRACTIONS[mixedChar[2]];
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  if (s in FRACTIONS) return FRACTIONS[s];
  return Number(s);
}

function unitSeconds(unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('h')) return 3600;
  if (u.startsWith('m')) return 60;
  return 1;
}

function labelFor(seconds: number): string {
  // 90 seconds is "90 sec", never "2 min".
  return seconds < 60 || (seconds < 120 && seconds % 60 !== 0) ? `${seconds} sec` : formatMinutes(Math.round(seconds / 60));
}

const MIN_SECONDS = 5;
const MAX_SECONDS = 12 * 3600;

export function findTimes(step: string): FoundTime[] {
  const out: FoundTime[] = [];
  const seen = new Set<number>();
  TIME.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TIME.exec(step)) !== null) {
    let seconds: number;
    let unit: string;
    if (m[1] !== undefined) {
      seconds = numberValue(m[1]) * unitSeconds(m[2]);
      unit = m[2];
    } else {
      const w = m[3].toLowerCase();
      unit = m[4];
      seconds = (w === 'half an' ? 0.5 : 1) * unitSeconds(unit);
    }
    if (unitSeconds(unit) === 3600) {
      TAIL.lastIndex = TIME.lastIndex;
      const t = TAIL.exec(step);
      if (t) {
        seconds += t[1] ? 1800 : numberValue(t[2]) * 60;
        TIME.lastIndex = TAIL.lastIndex;
      }
    }
    seconds = Math.round(seconds);
    if (!(seconds >= MIN_SECONDS && seconds <= MAX_SECONDS)) continue;
    if (seen.has(seconds)) continue;
    seen.add(seconds);
    out.push({ seconds, label: labelFor(seconds), at: m.index });
    if (out.length === 3) break;
  }
  return out;
}

const COOK_WORDS = [
  'simmer', 'boil', 'bake', 'roast', 'broil', 'grill', 'sauté', 'saute', 'fry', 'cook', 'brown', 'toast', 'steam',
  'rest', 'chill', 'marinate', 'soak', 'rise', 'cool', 'reduce', 'heat', 'warm', 'melt', 'microwave', 'stir', 'knead',
];

function formsOf(base: string): string[] {
  const forms = new Set([base, `${base}ing`, `${base}ed`, `${base}d`]);
  const last = base[base.length - 1];
  if (base.endsWith('e')) forms.add(`${base.slice(0, -1)}ing`);
  if (base.endsWith('y')) {
    forms.add(`${base.slice(0, -1)}ied`);
    forms.add(`${base.slice(0, -1)}ies`);
  }
  forms.add(`${base}${last}ing`);
  forms.add(`${base}${last}ed`);
  return [...forms];
}

const FORM_TO_BASE = new Map<string, string>();
for (const base of COOK_WORDS) for (const f of formsOf(base)) if (!FORM_TO_BASE.has(f)) FORM_TO_BASE.set(f, base);
const FORM_RE = new RegExp(
  `(?<![\\p{L}])(${[...FORM_TO_BASE.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])`,
  'giu',
);

/** The nearest cooking word before the time, as a name: "Simmer". Otherwise "Step 3". */
export function timerName(step: string, at: number, stepIndex: number): string {
  let found: string | null = null;
  FORM_RE.lastIndex = 0;
  const before = step.slice(0, Math.max(0, at));
  let m: RegExpExecArray | null;
  while ((m = FORM_RE.exec(before)) !== null) found = FORM_TO_BASE.get(m[1].toLowerCase()) ?? found;
  if (!found) return `Step ${stepIndex + 1}`;
  return found[0].toUpperCase() + found.slice(1);
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return plural(s, 'second');
  const totalMinutes = Math.round(s / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return plural(m, 'minute');
  return m === 0 ? plural(h, 'hour') : `${plural(h, 'hour')} ${plural(m, 'minute')}`;
}

export interface Timer {
  id: string;
  mealId: string;
  mealName: string;
  name: string;
  stepIndex: number | null;
  seconds: number;
  endsAt: number;
  rang: boolean;
}

export const MAX_TIMERS = 6;

export function startTimer(list: Timer[], t: Omit<Timer, 'endsAt' | 'rang'>, now: number): Timer[] | 'full' {
  const made: Timer = { ...t, endsAt: now + t.seconds * 1000, rang: false };
  if (list.some((x) => x.id === t.id)) return list.map((x) => (x.id === t.id ? made : x));
  if (list.length >= MAX_TIMERS) return 'full';
  return [...list, made];
}

export function stopTimer(list: Timer[], id: string): Timer[] {
  return list.filter((t) => t.id !== id);
}

const extra = (t: Timer): number => (t.seconds < 600 ? 60 : 300);

export function addTime(list: Timer[], id: string, now: number): Timer[] {
  return list.map((t) => {
    if (t.id !== id) return t;
    const more = extra(t);
    return { ...t, seconds: t.seconds + more, endsAt: Math.max(now, t.endsAt) + more * 1000, rang: false };
  });
}

export function secondsLeft(t: Timer, now: number): number {
  return Math.max(0, Math.ceil((t.endsAt - now) / 1000));
}

export const isDone = (t: Timer, now: number): boolean => now >= t.endsAt;

export const toRing = (list: Timer[], now: number): Timer[] => list.filter((t) => isDone(t, now) && !t.rang);

export function markRung(list: Timer[], ids: string[]): Timer[] {
  return list.map((t) => (ids.includes(t.id) ? { ...t, rang: true } : t));
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function moreLabel(t: Timer): '1 more minute' | '5 more minutes' {
  return extra(t) === 60 ? '1 more minute' : '5 more minutes';
}

const STALE_MS = 3_600_000;

function parseOne(x: unknown): Timer | null {
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  const { id, mealId, mealName, name, stepIndex, seconds, endsAt, rang } = o;
  if (typeof id !== 'string' || typeof mealId !== 'string' || typeof mealName !== 'string' || typeof name !== 'string') return null;
  if (!(stepIndex === null || (typeof stepIndex === 'number' && Number.isInteger(stepIndex) && stepIndex >= 0))) return null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (typeof endsAt !== 'number' || !Number.isFinite(endsAt)) return null;
  if (rang !== undefined && typeof rang !== 'boolean') return null;
  return { id, mealId, mealName, name, stepIndex: stepIndex as number | null, seconds, endsAt, rang: rang === true };
}

/** A saved timer list read back: anything malformed, or finished over an hour ago, is dropped. */
export function parseTimers(raw: unknown, now: number): Timer[] {
  if (!Array.isArray(raw)) return [];
  const out: Timer[] = [];
  for (const x of raw) {
    const t = parseOne(x);
    if (t && now - t.endsAt <= STALE_MS && !out.some((y) => y.id === t.id)) out.push(t);
  }
  return out.slice(0, MAX_TIMERS);
}
