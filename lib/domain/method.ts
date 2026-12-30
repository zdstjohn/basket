import { formatMinutes } from '@/lib/week/format';
import type { CookMethod, MealFacts } from './types';

export const METHOD_LABEL: Record<CookMethod, string> = {
  stovetop: 'Stovetop',
  oven: 'Oven',
  slow_cooker: 'Slow cooker',
  pressure_cooker: 'Pressure cooker',
  grill: 'Grill',
  no_cook: 'No cooking',
};

const COOK_METHODS = Object.keys(METHOD_LABEL) as CookMethod[];

export const MAX_STEPS = 60;
export const MAX_STEP_CHARS = 1000;
export const MAX_STEPS_CHARS = 30_000;
const MAX_MINUTES = 2880;
const MAX_COUNT = 2_147_483_647;

const TAG = /<\/?[a-z][^<>]*>/gi;

/** One step as text: tags stripped, whitespace collapsed, at most 1,000 characters (never half a surrogate pair). */
function cleanStep(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // A tag becomes a mark first. A mark beside a space, at either end or before punctuation goes; any other becomes a
  // space ("Mix<br>well." stays two words). Spaces the page wrote itself, such as "( about 5 minutes )", stay.
  let s = raw
    .replace(/\u0000/g, '')
    .replace(TAG, '\u0000')
    .replace(/[\s\u0000]+/g, (run) => (/\s/.test(run) ? ' ' : '\u0000'))
    .replace(/^\u0000|\u0000$|\u0000(?=[.,;:!?)])/g, '')
    .replace(/\u0000/g, ' ')
    .trim();
  if (s.length > MAX_STEP_CHARS) {
    s = s.slice(0, MAX_STEP_CHARS);
    if (/[\uD800-\uDBFF]$/.test(s)) s = s.slice(0, -1);
    s = s.trimEnd();
  }
  return s || null;
}

/** Strings only; at most 60 steps and 30,000 characters in all (stops before the step that would pass it); null when none. */
export function cleanSteps(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  let total = 0;
  for (const entry of raw) {
    const s = cleanStep(entry);
    if (!s) continue;
    if (total + s.length > MAX_STEPS_CHARS) break;
    out.push(s);
    total += s.length;
    if (out.length === MAX_STEPS) break;
  }
  return out.length > 0 ? out : null;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A whole number of minutes from 1 to 2,880 (two days), else null. */
export function cleanMinutes(n: unknown): number | null {
  if (!finite(n)) return null;
  const m = Math.round(n);
  return m >= 1 && m <= MAX_MINUTES ? m : null;
}

/** A rating from 0 to 5, to one decimal. It guesses no scale: jsonld.ts scales first when the page says. */
export function cleanRating(n: unknown): number | null {
  if (!finite(n) || n < 0 || n > 5) return null;
  return Math.round(n * 10) / 10;
}

/** A count from 0 to 2,147,483,647 (a Postgres int), rounded down, else null. */
export function cleanCount(n: unknown): number | null {
  if (!finite(n) || n < 0 || n > MAX_COUNT) return null;
  return Math.floor(n);
}

const isCookMethod = (v: unknown): v is CookMethod => typeof v === 'string' && (COOK_METHODS as string[]).includes(v);

/** Every writer of meal facts goes through this, so no recipe can trip a table check. */
export function cleanFacts(raw: { [K in keyof MealFacts]?: unknown }): MealFacts {
  return {
    steps: cleanSteps(raw.steps),
    totalMinutes: cleanMinutes(raw.totalMinutes),
    method: isCookMethod(raw.method) ? raw.method : null,
    makeAhead: raw.makeAhead === true,
    rating: cleanRating(raw.rating),
    ratingCount: cleanCount(raw.ratingCount),
    likes: cleanCount(raw.likes),
  };
}

const RULES: [CookMethod, (t: string) => boolean][] = [
  ['slow_cooker', (t) => /slow cooker|crock pot|crockpot/.test(t)],
  ['pressure_cooker', (t) => /instant pot|pressure cook/.test(t)],
  ['grill', (t) => t.replace(/grilled cheese/g, '').includes('grill')],
  // "until it reads 165°F" is the meat's own heat, never the oven's.
  ['oven', (t) => /preheat|bake|roast|broil|\b(?:2[5-9]\d|[345]\d\d) ?(?:°|º|degrees?)/.test(t)],
  ['stovetop', (t) => /simmer|sauté|saute|boil|skillet|saucepan|stir fry|medium heat/.test(t)],
];

const normal = (s: string): string => s.toLowerCase().replace(/-/g, ' ');

function firstRule(text: string): CookMethod | null {
  for (const [method, test] of RULES) if (test(text)) return method;
  return null;
}

const APPLIANCE = String.raw`(?:slow cooker|crock ?pot|instant pot|pressure cooker|grill|oven|microwave|stove ?top|air fryer)`;
const OR_APPLIANCE = new RegExp(String.raw`\bor (?:(?:in|on|use|with|a|an|the|your) )*${APPLIANCE}\b`);

/**
 * True when a step offers several ways to cook ("microwave, or slow cooker, or oven", "choose one method"): it does not
 * say the dish is made in any one of them. "Bake in the oven 15 minutes, or until done" is one way.
 */
export function offersChoice(step: string): boolean {
  const t = normal(step);
  return /\bchoose (?:one|a|your)\b/.test(t) || (OR_APPLIANCE.test(t) && (t.match(new RegExp(APPLIANCE, 'g')) ?? []).length >= 2);
}

/** What the steps say to do: without choices between ways to cook, or advice ("before you grill, bake, or cook chicken"). */
const firmSteps = (steps: string[]): string =>
  normal(steps.filter((s) => !offersChoice(s)).flatMap((s) => s.split(/(?<=[.!?])\s+/)).filter((s) => !/\bbefore you (?:grill|bake|cook)\b/i.test(s)).join(' \n '));

/** How a dish is cooked, read from its title and then its steps; null when nothing says. */
export function cookMethod(title: string, steps: string[] | null): CookMethod | null {
  const t = normal(title);
  const fromTitle = firstRule(t) ?? (t.includes('no cook') ? 'no_cook' : null);
  if (fromTitle) return fromTitle;
  return steps && steps.length > 0 ? firstRule(firmSteps(steps)) : null;
}

const count = (n: number): string => n.toLocaleString('en-US');

/** "★ 4.7 from 812 ratings" (or "★ 4.7" with no count), else "♥ 2,340 likes"; null when the page gave neither. */
export function popularity(f: MealFacts): string | null {
  if (f.rating !== null) {
    const n = f.ratingCount;
    return n !== null && n > 0 ? `★ ${f.rating} from ${count(n)} ${n === 1 ? 'rating' : 'ratings'}` : `★ ${f.rating}`;
  }
  if (f.likes !== null && f.likes > 0) return `♥ ${count(f.likes)} ${f.likes === 1 ? 'like' : 'likes'}`;
  return null;
}

/**
 * "40 min · Stovetop · ★ 4.7 from 812 ratings", or "♥ 2,340 likes" when there is no rating; null when there is
 * nothing to say. `source` is the recipe's site: callers show it beside the line, it is not part of it.
 */
export function factsLine(f: MealFacts, source: string | null): string | null {
  void source;
  const parts: string[] = [];
  if (f.totalMinutes !== null) parts.push(formatMinutes(f.totalMinutes));
  if (f.method !== null) parts.push(METHOD_LABEL[f.method]);
  const pop = popularity(f);
  if (pop) parts.push(pop);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * What else the meal keeps from its recipe page, for the facts editor:
 * "7 steps and ★ 4.7 from 812 ratings, from Budget Bytes. Only your household sees the steps."; null when nothing.
 */
export function alsoSaved(f: MealFacts, source: string | null): string | null {
  const n = f.steps?.length ?? 0;
  const steps = n > 0 ? `${count(n)} ${n === 1 ? 'step' : 'steps'}` : null;
  const pop = popularity(f);
  if (!steps && !pop) return null;
  const what = steps && pop ? `${steps} and ${pop}` : (steps ?? pop);
  const from = source ? `, from ${source}` : '';
  return `${what}${from}.${steps ? ' Only your household sees the steps.' : ''}`;
}

/** The parts of a meal's facts the household sets by hand. */
export type HandFacts = Pick<MealFacts, 'totalMinutes' | 'method' | 'makeAhead'>;

/**
 * What the facts sheet changed from what it opened with. Only these are written, so a value the backfill wrote while
 * the sheet was open (a method, a time) stays unless the household changed that very field.
 */
export function changedFacts(opened: HandFacts, now: HandFacts): Partial<HandFacts> {
  const out: Partial<HandFacts> = {};
  if (now.totalMinutes !== opened.totalMinutes) out.totalMinutes = now.totalMinutes;
  if (now.method !== opened.method) out.method = now.method;
  if (now.makeAhead !== opened.makeAhead) out.makeAhead = now.makeAhead;
  return out;
}
