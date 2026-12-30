import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import type { DoneTask, Task } from '@/lib/cook/together';

// Where the cook is on a dinner of several dishes, kept on the phone like Cook mode's own place (saveDraft, so it expires,
// and sign-out removes it: the key starts with "cook-"). Nothing here throws.

export interface TogetherPlace {
  day: string;
  /** The minute dinner is meant for. */
  target: number;
  started: boolean;
  done: DoneTask[];
  /** The step on screen, and the minute it begins (ahead of now while the cook is free). */
  current: { dish: number; index: number; from: number } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MOST_SIDES = 6;

export interface TogetherParams {
  nightId: string;
  /** The dinner first, then its sides. */
  mealIds: string[];
  /** "HH:MM", or null when the address does not say. */
  at: string | null;
}

/** A dinner with sides in the address, or null: then Cook mode opens one recipe as always. */
export function readTogetherParams(search: string): TogetherParams | null {
  const p = new URLSearchParams(search);
  const meal = p.get('meal') ?? '';
  const night = p.get('night') ?? '';
  if (!UUID.test(meal) || !UUID.test(night)) return null;
  const sides = [...new Set((p.get('sides') ?? '').split(',').filter((id) => UUID.test(id) && id !== meal))].slice(0, MOST_SIDES);
  if (sides.length === 0) return null;
  const at = p.get('at');
  return { nightId: night, mealIds: [meal, ...sides], at: at !== null && HHMM.test(at) ? at : null };
}

/** Its own key for its own dishes: a side added or taken off since starts a new plan. */
const keyOf = (p: TogetherParams): string => `cook-together:${p.nightId}:${p.mealIds.map((id) => id.slice(0, 8)).join('.')}`;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

export function saveTogether(p: TogetherParams, place: TogetherPlace): void {
  saveDraft(keyOf(p), place);
}

export function clearTogether(p: TogetherParams): void {
  clearDraft(keyOf(p));
}

/** Today's place, or null. */
export function loadTogether(p: TogetherParams, today: string): TogetherPlace | null {
  try {
    const s = loadDraft<unknown>(keyOf(p));
    if (!isObj(s) || s.day !== today || !isInt(s.target) || typeof s.started !== 'boolean' || !Array.isArray(s.done)) return null;
    if (!s.done.every((d) => isObj(d) && isInt(d.dish) && isInt(d.index) && isInt(d.at))) return null;
    const c = s.current;
    if (c !== null && !(isObj(c) && isInt(c.dish) && isInt(c.index) && isInt(c.from))) return null;
    return s as unknown as TogetherPlace;
  } catch {
    return null;
  }
}

/** A place that still fits these dishes: a recipe whose steps changed since starts over rather than on the wrong step. */
export function fits(place: TogetherPlace, dishes: Task[][]): boolean {
  const all = place.current ? [...place.done, place.current] : place.done;
  return all.every((d) => dishes[d.dish]?.[d.index] !== undefined);
}
