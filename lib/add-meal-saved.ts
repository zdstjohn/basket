import { z } from 'zod';
import { IngredientLineSchema, RecipeDraftSchema, type RecipeDraft } from '@/lib/ai/schemas';
import { findFlags } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';

export type AddMealTab = 'search' | 'paste' | 'favorites';

/** What Add a meal keeps in localStorage between visits. */
export interface SavedAddMeal {
  tab: AddMealTab;
  query: string;
  paste: string;
  draft: RecipeDraft | null;
  saveFavorite: boolean;
  /** Only the food words of the picked recipe that matched someone's list ("almonds"), never its lines. */
  matched: string[];
  /** A meal typed by hand before the household loaded: its servings still wait for the household's (optional, old saves have none). */
  servingsPending?: boolean;
}

const MOST_WORDS = 30;
const LONGEST_WORD = 80;

/** The words of a recipe's own lines that matched what someone won't eat or is allergic to. Nothing else is kept. */
export function matchedWords(lines: string[], people: Person[]): string[] {
  if (lines.length === 0 || people.length === 0) return [];
  return [...new Set(findFlags(lines, people).flatMap((f) => f.found))].slice(0, MOST_WORDS);
}

function readWords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((w): w is string => typeof w === 'string' && w.length > 0 && w.length <= LONGEST_WORD).slice(0, MOST_WORDS);
}

/** A stored draft may have no ingredients yet ("Type it myself" before the first line). The API and saveMeal still need one. */
const SavedDraftSchema = RecipeDraftSchema.extend({ ingredients: z.array(IngredientLineSchema).max(60) });

const MAX_NAME = 120;

/** The servings a meal typed by hand is written for: the household's, within the draft's 1–24; 4 when unknown or none. */
export function typedServings(servings: number | undefined): number {
  return servings !== undefined && Number.isFinite(servings) && servings > 0 ? Math.min(24, Math.max(1, servings)) : 4;
}

/**
 * A meal started by hand, with only its name ("Type it myself"): no AI, no network. The one empty-name guard:
 * the name is trimmed (and cut to 120 characters), and an empty one is refused. It starts at the household's own
 * servings, so amounts typed for the family are not scaled (within the draft's 1–24; 4 when there is no one yet).
 */
export function blankDraft(name: string, servings?: number): RecipeDraft {
  const clean = name.trim().slice(0, MAX_NAME).trim();
  if (!clean) throw new RangeError('A meal needs a name');
  return {
    name: clean,
    baseServings: typedServings(servings),
    ingredients: [],
    vegSwap: null,
    sourceUrl: null,
    photo: null,
    personChanges: [],
    steps: null,
    totalMinutes: null,
    method: null,
    makeAhead: false,
    rating: null,
    ratingCount: null,
    likes: null,
  };
}

const MAX_START_QUERY = 80;

/** The `q` a link may carry: a string of 1–80 characters after trimming, else undefined. */
export function startQuery(q: unknown): string | undefined {
  if (typeof q !== 'string') return undefined;
  const t = q.trim();
  return t.length >= 1 && t.length <= MAX_START_QUERY ? t : undefined;
}

const TABS: AddMealTab[] = ['search', 'paste', 'favorites'];

/** Checks a stored draft: anything malformed is dropped (null), never trusted. */
export function parseSavedAddMeal(raw: unknown): SavedAddMeal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!TABS.includes(r.tab as AddMealTab)) return null;
  if (typeof r.query !== 'string' || typeof r.paste !== 'string' || typeof r.saveFavorite !== 'boolean') return null;
  let draft: RecipeDraft | null = null;
  if (r.draft !== null && r.draft !== undefined) {
    const parsed = SavedDraftSchema.safeParse(r.draft);
    if (!parsed.success) return null;
    draft = parsed.data;
  }
  return { tab: r.tab as AddMealTab, query: r.query, paste: r.paste, draft, saveFavorite: r.saveFavorite, matched: readWords(r.matched), servingsPending: draft !== null && r.servingsPending === true };
}
