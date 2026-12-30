import { offersChoice } from '@/lib/domain/method';
import type { CookMethod, IngredientLine } from '@/lib/domain/types';

/*
 * What a dinner needs ahead: thaw, marinate, soak, start the slow cooker, or a step
 * the recipe says to do the night before. Plain patterns only, no AI.
 *
 * A thaw step is made only when the recipe itself says to thaw, defrost or move a food
 * to the fridge. A frozen ingredient alone never makes one, so nuggets, fish sticks,
 * frozen pizza, edamame and frozen vegetables (all cooked from frozen) get nothing.
 *
 * The hours reader below is separate from lib/cook/timers.ts on purpose: findTimes
 * ignores "overnight" and anything over 12 hours, and lib/domain may not import lib/cook.
 */

export type PrepKind = 'thaw' | 'marinate' | 'soak' | 'slow_cooker' | 'other';
export interface PrepItem {
  id: string;
  kind: PrepKind;
  text: string;
  when: 'night_before' | 'hours_before';
  hours: number | null;
  on: boolean;
}

export const MAX_PREP = 8;
export const DEFAULT_DINNER = '18:00';

const KINDS: readonly PrepKind[] = ['thaw', 'marinate', 'soak', 'slow_cooker', 'other'];
const ID_RE = /^[a-z0-9]{1,12}$/;
const MAX_TEXT = 80;
const MAX_DONE = 40;
const PROTEIN = new Set(['meat', 'fish', 'veg_protein']);

/* ---------------------------------------------------------------- length of time */

const NUM = String.raw`(?:\d+(?:\.\d+)?(?:\s+\d+\/\d+|\s*½)?|\d+\/\d+|½)`;
const HOURS_RE = new RegExp(String.raw`(${NUM})(?:\s*(?:to|-|–|—)\s*(${NUM}))?\s*-?\s*(?:hours?|hrs?)\b`, 'gi');

function readNumber(raw: string): number {
  const s = raw.trim();
  let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+(?:\.\d+)?)\s*½$/.exec(s);
  if (m) return Number(m[1]) + 0.5;
  if (s === '½') return 0.5;
  m = /^(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) / Number(m[2]);
  return Number(s);
}

/** Every "N hours" in a text (a range gives its longer end). Minutes are ignored. */
function hoursIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(HOURS_RE)) {
    const a = readNumber(m[1]);
    const b = m[2] === undefined ? a : readNumber(m[2]);
    const h = Math.max(a, b);
    if (Number.isFinite(h) && h > 0) out.push(h);
  }
  return out;
}

const OVERNIGHT_RE = /\bovernight\b/i;
const halfUp = (h: number): number => Math.ceil(h * 2) / 2;

const CLAUSE_SPLIT_RE =
  /[.!?](?=\s|$)|;|,?\s*\b(?:then|before|after|while)\b|\band\s+(?:then\s+)?(?:bake|cook|simmer|roast|grill|boil|fry|sear|broil|braise|steam)\b/i;

/** The part of a step that holds the verb, from the verb to the end of its clause, so a cook time later on is left out. */
function clauseOf(step: string, verb: RegExp): string {
  for (const clause of step.split(CLAUSE_SPLIT_RE)) {
    const m = verb.exec(clause);
    if (m) return clause.slice(m.index);
  }
  return '';
}

/** How far ahead a step's length of time puts it, or null when it is under an hour or has none. */
function whenOf(step: string, verb: RegExp): Pick<PrepItem, 'when' | 'hours'> | null {
  const text = clauseOf(step, verb);
  if (OVERNIGHT_RE.test(text)) return { when: 'night_before', hours: null };
  const hs = hoursIn(text);
  if (hs.length === 0) return null;
  const h = Math.max(...hs);
  if (h >= 8) return { when: 'night_before', hours: null };
  if (h >= 1) return { when: 'hours_before', hours: halfUp(h) };
  return null;
}

/* ---------------------------------------------------------------- the food phrase */

const STOP = new Set(['for', 'in', 'overnight', 'until', 'at', 'with', 'then', 'and', 'or', 'to', 'from', 'under']);

/** The 1–4 words after the verb, skipping a leading "the"; null otherwise. "frozen" is left out. */
function foodPhrase(step: string, verb: RegExp): string | null {
  const m = verb.exec(step);
  if (!m) return null;
  const rest = step.slice(m.index + m[0].length);
  const cut = rest.split(/[^\p{L}\s'’-]/u)[0];
  const words = cut.split(/\s+/).filter(Boolean);
  if (words[0]?.toLowerCase() === 'the') words.shift();
  const phrase: string[] = [];
  for (const w of words) {
    if (STOP.has(w.toLowerCase())) break;
    phrase.push(w);
  }
  if (phrase.length < 1 || phrase.length > 4) return null;
  const food = withoutFrozen(phrase.join(' '));
  return food === '' ? null : food;
}

function withoutFrozen(s: string): string {
  return s.replace(/\bfrozen\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

const isProtein = (i: IngredientLine): boolean => PROTEIN.has(i.role);

/* ---------------------------------------------------------------- findPrep */

const THAW_WORD_RE = /\b(?:thaw|thawed|thawing|defrost|defrosted|defrosting)\b/i;
const MOVE_RE = /\bmove\b.*?\b(?:to the fridge|from the freezer)\b/i;
const THAW_WORDS = String.raw`(?:thaw|thawing|thawed|defrost|defrosting|defrosted)`;
const NO_THAW_RE = new RegExp(
  String.raw`\bfrom frozen\b|\b(?:no need to|no need for|do not|don['’]t|needn['’]t|without)\s+${THAW_WORDS}\b|\bno\s+${THAW_WORDS}\s+(?:is\s+)?(?:needed|necessary|required)\b`,
  'i',
);
// verb forms and the past participle ("marinated", "soaked"); the hours must sit in the verb's own clause.
const MARINATE_RE = /\bmarinat(?:e|es|ed|ing)\b/i;
const SOAK_RE = /\bsoak(?:s|ed|ing)?\b/i;
const SLOW_RE = /slow[\s-]cooker|crock[\s-]?pot/i;
const AHEAD_RE = /\bovernight\b|\bthe night before\b|\ba day ahead\b|\bthe day before\b/i;
const NOT_AHEAD_RE = /leftover|keeps|store/i;

function cutText(s: string): string {
  if (s.length <= MAX_TEXT) return s;
  const room = s.slice(0, MAX_TEXT - 1);
  const sp = room.lastIndexOf(' ');
  return `${(sp > 0 ? room.slice(0, sp) : room).trimEnd()}…`;
}

function slowHours(steps: string[], totalMinutes: number | null): { hours: number; step: number | null } {
  const at = (re: RegExp): { hours: number; step: number } | null => {
    for (let i = 0; i < steps.length; i++) {
      const m = re.exec(steps[i]);
      if (m) {
        const hs = hoursIn(m[0]);
        if (hs.length > 0) return { hours: Math.max(...hs), step: i };
      }
    }
    return null;
  };
  // "on high for 1 hour, then on low for 5 to 6 hours" is both, one after the other.
  const all = steps.join(' ');
  const both = new RegExp(String.raw`\bhigh\s+(?:for\s+)?(?:about\s+)?(${NUM})\s*-?\s*(?:hours?|hrs?)\b([^.]{0,40}[.;,]?[^.]{0,60}?)\blow\b[^.]{0,40}?(${NUM}(?:\s*(?:to|-|–|—)\s*${NUM})?\s*-?\s*(?:hours?|hrs?))\b`, 'i').exec(all);
  if (both && /\b(?:then|reduce|turn|lower)\b/i.test(both[2]) && !/\bor\b/i.test(both[2])) {
    const at = steps.findIndex((s) => /\blow\b/i.test(s) && hoursIn(s).length > 0);
    return { hours: Math.min(12, Math.max(2, halfUp(readNumber(both[1]) + Math.max(...hoursIn(both[3]))))), step: at < 0 ? null : at };
  }
  const lead = String.raw`\s+(?:for\s+)?(?:(?:about|at least|up to)\s+)?`;
  const tail = String.raw`(?:\s*(?:to|-|–|—)\s*${NUM})?\s*-?\s*(?:hours?|hrs?)\b`;
  const found = at(new RegExp(String.raw`\blow${lead}${NUM}${tail}`, 'i')) ?? at(new RegExp(String.raw`\bhigh${lead}${NUM}${tail}`, 'i'));
  const raw = found?.hours ?? (totalMinutes !== null && totalMinutes > 0 ? totalMinutes / 60 : 8);
  return { hours: Math.min(12, Math.max(2, halfUp(raw))), step: found?.step ?? null };
}

export function findPrep(r: {
  name: string;
  steps: string[] | null;
  ingredients: IngredientLine[];
  method: CookMethod | null;
  totalMinutes: number | null;
}): PrepItem[] {
  const steps = r.steps ?? [];
  const used = new Set<number>();
  const out: PrepItem[] = [];
  const item = (id: string, kind: PrepKind, text: string, w: Pick<PrepItem, 'when' | 'hours'>): PrepItem => ({
    id,
    kind,
    text,
    when: w.when,
    hours: w.hours,
    on: true,
  });

  // thaw: only when a step says so.
  const thawAt = steps.findIndex((s) => (THAW_WORD_RE.test(s) || MOVE_RE.test(s)) && !NO_THAW_RE.test(s));
  if (thawAt >= 0) {
    const step = steps[thawAt];
    const frozen = r.ingredients.find((i) => isProtein(i) && (/\bfrozen\b/i.test(i.canonical) || /\bfrozen\b/i.test(i.note ?? '')));
    const food =
      foodPhrase(step, /\b(?:thaw|defrost|move)\b/i) ??
      (frozen ? withoutFrozen(frozen.canonical) || null : null) ??
      r.ingredients.find(isProtein)?.canonical ??
      null;
    if (food) {
      used.add(thawAt);
      out.push(item('thaw', 'thaw', `Move the ${food} from the freezer to the fridge`, { when: 'night_before', hours: null }));
    }
  }

  // marinate: a step with a length of time of an hour or more.
  for (let i = 0; i < steps.length; i++) {
    if (used.has(i) || !MARINATE_RE.test(steps[i])) continue;
    const w = whenOf(steps[i], MARINATE_RE);
    if (!w) continue;
    const phrase = foodPhrase(steps[i], /\bmarinate\b/i) ?? r.ingredients.find(isProtein)?.canonical ?? null;
    used.add(i);
    out.push(item('marinate', 'marinate', phrase ? `Marinate the ${phrase}` : 'Start the marinade', w));
    break;
  }

  // soak: the same, with its own wording.
  for (let i = 0; i < steps.length; i++) {
    if (used.has(i) || !SOAK_RE.test(steps[i])) continue;
    const w = whenOf(steps[i], SOAK_RE);
    if (!w) continue;
    const phrase = foodPhrase(steps[i], /\bsoak\b/i);
    used.add(i);
    out.push(item('soak', 'soak', phrase ? `Soak the ${phrase}` : 'Soak what the recipe says to', w));
    break;
  }

  // slow cooker. One way among several ("microwave, or slow cooker, or oven") is no reason to start one.
  if (r.method === 'slow_cooker' || SLOW_RE.test(r.name) || steps.some((s) => SLOW_RE.test(s) && !offersChoice(s))) {
    const { hours, step } = slowHours(steps, r.totalMinutes);
    if (step !== null) used.add(step);
    out.push(item('slow', 'slow_cooker', 'Start the slow cooker', { when: 'hours_before', hours }));
  }

  // other: a step the recipe says to do the night or day before.
  const otherAt = steps.findIndex(
    (s, i) => !used.has(i) && AHEAD_RE.test(s) && !NOT_AHEAD_RE.test(s) && !NO_THAW_RE.test(s),
  );
  if (otherAt >= 0) {
    const first = steps[otherAt].trim().split(/(?<=[.!?])\s+/)[0];
    out.push(item('other', 'other', cutText(first), { when: 'night_before', hours: null }));
  }

  return out;
}

/* ---------------------------------------------------------------- stored shapes */

const isHalfHours = (h: unknown): h is number =>
  typeof h === 'number' && Number.isFinite(h) && h >= 0.5 && h <= 12 && Number.isInteger(h * 2);

export function cleanPrep(raw: unknown): PrepItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PrepItem[] = [];
  const ids = new Set<string>();
  for (const v of raw) {
    if (out.length >= MAX_PREP) break;
    if (typeof v !== 'object' || v === null) continue;
    const o = v as Record<string, unknown>;
    if (typeof o.kind !== 'string' || !(KINDS as readonly string[]).includes(o.kind)) continue;
    if (typeof o.id !== 'string' || !ID_RE.test(o.id) || ids.has(o.id)) continue;
    if (o.when !== 'night_before' && o.when !== 'hours_before') continue;
    if (typeof o.text !== 'string') continue;
    const text = o.text.trim().slice(0, MAX_TEXT).trim();
    if (text === '') continue;
    const timed = o.when === 'hours_before' && isHalfHours(o.hours);
    ids.add(o.id);
    out.push({
      id: o.id,
      kind: o.kind as PrepKind,
      text,
      when: timed ? 'hours_before' : 'night_before',
      hours: timed ? (o.hours as number) : null,
      on: typeof o.on === 'boolean' ? o.on : true,
    });
  }
  return out;
}

export function cleanDone(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (out.length >= MAX_DONE) break;
    if (typeof v === 'string' && ID_RE.test(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/* ---------------------------------------------------------------- times of day */

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

/** "HH:MM" from "HH:MM" or "HH:MM:SS"; DEFAULT_DINNER for anything else. */
export function dinnerClock(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_DINNER;
  const m = CLOCK_RE.exec(raw.trim());
  return m ? `${m[1]}:${m[2]}` : DEFAULT_DINNER;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Minutes after midnight of an "HH:MM" (or "HH:MM:SS") already checked as a clock. */
export const clockMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The time of day an hours_before item is due; null for night_before or before midnight. */
export function byTime(item: PrepItem, dinnerTime: string): string | null {
  if (item.when !== 'hours_before' || item.hours === null) return null;
  const m = CLOCK_RE.exec(dinnerTime.trim());
  if (!m) return null;
  const at = Number(m[1]) * 60 + Number(m[2]) - Math.round(item.hours * 60);
  if (at < 0) return null;
  return `${pad(Math.floor(at / 60))}:${pad(at % 60)}`;
}

/** "10:00 am", "12:30 pm", "12:00 am". */
export function clockWords(hhmm: string): string {
  const m = CLOCK_RE.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/** "½ hour", "1 hour", "1½ hours", "8 hours": a length in halves of an hour, singular only for one or a half. */
export function hoursWords(hours: number): string {
  const whole = Math.floor(hours);
  const half = hours - whole >= 0.5;
  const n = whole === 0 ? (half ? '½' : '0') : `${whole}${half ? '½' : ''}`;
  return `${n} ${hours === 1 || hours === 0.5 ? 'hour' : 'hours'}`;
}

/** The line on the dinner's sheet: every item that is on, or null when none is. */
export function aheadLine(items: PrepItem[], dinnerTime: string): string | null {
  const parts = items
    .filter((p) => p.on)
    .map((p) => {
      const what = p.text.charAt(0).toLowerCase() + p.text.slice(1);
      if (p.when === 'night_before' || p.hours === null) return `${what} the night before`;
      const by = byTime(p, dinnerTime);
      return by !== null ? `${what} by ${clockWords(by)}` : `${what} ${hoursWords(p.hours)} before dinner`;
    });
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function newPrepItem(): PrepItem {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = 'u';
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return { id, kind: 'other', text: '', when: 'night_before', hours: null, on: true };
}
