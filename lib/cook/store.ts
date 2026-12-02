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
}

export const COOK_KEY_PATTERN = /^cook[:-]/;

const TIMERS_KEY = 'cook-timers';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function mealShaped(m: unknown): boolean {
  return isObj(m) && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.baseServings === 'number' && Array.isArray(m.ingredients);
}

function peopleShaped(p: unknown): boolean {
  return Array.isArray(p) && p.every((x) => isObj(x) && typeof x.id === 'string' && typeof x.name === 'string');
}

export function loadCook(mealId: string): CookSnapshot | null {
  try {
    const s = loadDraft<Record<string, unknown>>(`cook:${mealId}`);
    if (!isObj(s) || s.v !== 1 || s.mealId !== mealId || !mealShaped(s.meal) || !peopleShaped(s.people)) return null;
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
