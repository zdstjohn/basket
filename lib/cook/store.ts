import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import type { Meal, Person } from '@/lib/domain/types';
import { parseTimers, type Timer } from '@/lib/cook/timers';

// What the phone keeps for Cook mode. Every key goes through saveDraft, so all of them expire after 7 days,
// and sign-out removes them (COOK_KEY_PATTERN in lib/signout.ts). Nothing here throws.

export interface CookSnapshot {
  v: 1;
  mealId: string;
  meal: Meal;
  steps: string[] | null;
  totalMinutes: number | null;
  sourceUrl: string | null;
  sourceName: string | null;
  people: Person[];
  servingsOverride: number | null;
  /** A link, never read, no steps: phase (a)'s fill-in may still find them. */
  needsFacts: boolean;
  /** The dish's photo, for the top of the screen. Missing in a copy kept by an older version, and it may not load without signal. */
  photo?: { src: string; preview: string | null; width: number | null } | null;
  /** The photos of its recipe card, for See the card. Missing in a copy kept by an older version. */
  card?: { paths: string[]; from: string | null } | null;
}

export const COOK_KEY_PATTERN = /^cook[:-]/;

const TIMERS_KEY = 'cook-timers';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const strArray = (x: unknown): boolean => Array.isArray(x) && x.every(isStr);
const ROLES = ['meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other'];
const DIETS = ['none', 'vegetarian', 'vegan', 'pescatarian'];

function vegSwapShaped(v: unknown): boolean {
  return isObj(v) && isStr(v.canonical) && isNum(v.amountPerServing) && isStr(v.unit) && isStr(v.role) && ROLES.includes(v.role);
}

function ingredientShaped(l: unknown): boolean {
  return isObj(l) && isStr(l.canonical) && isNum(l.amount) && isStr(l.unit) && isStr(l.role) && ROLES.includes(l.role) && (l.note === undefined || isStr(l.note));
}

function changeShaped(c: unknown): boolean {
  return (
    isObj(c) && isStr(c.personId) && isStr(c.food) && (c.action === 'leave_out' || c.action === 'swap') && (c.swap === undefined || vegSwapShaped(c.swap))
  );
}

function mealShaped(m: unknown, mealId: string): boolean {
  return (
    isObj(m) &&
    m.id === mealId &&
    isStr(m.name) &&
    isNum(m.baseServings) &&
    Array.isArray(m.ingredients) &&
    m.ingredients.every(ingredientShaped) &&
    (m.vegSwap === null || vegSwapShaped(m.vegSwap)) &&
    typeof m.everyoneVegetarian === 'boolean' &&
    typeof m.isFavorite === 'boolean' &&
    (m.personChanges === undefined || (Array.isArray(m.personChanges) && m.personChanges.every(changeShaped)))
  );
}

function personShaped(x: unknown): boolean {
  return (
    isObj(x) &&
    isStr(x.id) &&
    isStr(x.name) &&
    isNum(x.age) &&
    isStr(x.diet) &&
    DIETS.includes(x.diet) &&
    isNum(x.appetite) &&
    strArray(x.dislikes) &&
    (x.allergies === undefined || strArray(x.allergies)) &&
    (x.updatedAt === undefined || isStr(x.updatedAt))
  );
}

function peopleShaped(p: unknown): boolean {
  return Array.isArray(p) && p.every(personShaped);
}

function photoShaped(p: unknown): boolean {
  return isObj(p) && isStr(p.src) && (p.preview === null || isStr(p.preview)) && (p.width === null || isNum(p.width));
}

const cardShaped = (c: unknown): boolean => isObj(c) && strArray(c.paths) && (c.from === null || isStr(c.from));

const orNull = (x: unknown, ok: (v: unknown) => boolean): boolean => x === null || ok(x);

export function loadCook(mealId: string): CookSnapshot | null {
  try {
    const s = loadDraft<Record<string, unknown>>(`cook:${mealId}`);
    if (!isObj(s) || s.v !== 1 || s.mealId !== mealId || !mealShaped(s.meal, mealId) || !peopleShaped(s.people)) return null;
    if (!orNull(s.steps, strArray) || !orNull(s.totalMinutes, isNum) || !orNull(s.sourceUrl, isStr) || !orNull(s.sourceName, isStr)) return null;
    if (!orNull(s.servingsOverride, isNum) || typeof s.needsFacts !== 'boolean') return null;
    if (s.photo !== undefined && !orNull(s.photo, photoShaped)) return null;
    if (s.card !== undefined && !orNull(s.card, cardShaped)) return null;
    return s as unknown as CookSnapshot;
  } catch {
    return null;
  }
}

/** True only when the snapshot was written and reads back. */
export function saveCook(s: CookSnapshot): boolean {
  try {
    saveDraft(`cook:${s.mealId}`, s);
    return loadCook(s.mealId) !== null;
  } catch {
    return false;
  }
}

export function savePlace(mealId: string, step: number, today: string): void {
  saveDraft(`cook-place:${mealId}`, { day: today, step });
}

export function loadPlace(mealId: string, today: string): number | null {
  try {
    const p = loadDraft<unknown>(`cook-place:${mealId}`);
    if (!isObj(p) || p.day !== today || typeof p.step !== 'number' || !Number.isInteger(p.step) || p.step < 0) return null;
    return p.step;
  } catch {
    return null;
  }
}

export function clearPlace(mealId: string): void {
  clearDraft(`cook-place:${mealId}`);
}

/** One list for the phone, every recipe. */
export function saveTimers(list: Timer[]): void {
  saveDraft(TIMERS_KEY, list);
}

export function loadTimers(now: number): Timer[] {
  try {
    return parseTimers(loadDraft<unknown>(TIMERS_KEY), now);
  } catch {
    return [];
  }
}
