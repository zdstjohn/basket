// Plan my week's draft, kept on the phone for the day it was made: a reload or a phone call never loses it, and
// nothing is written to the database until "Use this week". Anything that does not check out is removed.
import { z } from 'zod';
import { RecipeDraftSchema, RecipeOptionSchema } from '@/lib/ai/schemas';
import { QUICK_LABEL, type QuickReason } from '@/lib/domain/busy';
import { ALL_NEW, type NewCount, type Night, type OpenWhy, type PlanInput, type PointKey } from '@/lib/domain/plan';
import { LIKE_CHARS, MAX_AVOID, MAX_CRAVINGS, NO_LIKES, type Likes } from '@/lib/domain/likes';
import { TASTES } from '@/lib/domain/tastes';
import { CUISINES, PROTEIN_LABEL, type Cuisine, type Protein } from '@/lib/domain/variety';
import type { Day } from '@/lib/domain/weeks';
import { clearDraft, saveDraft } from '@/lib/drafts';
import type { NightAnswer, PlanAnswers } from './answers';
import type { FreshEntry } from './session';

export interface StoredDraft {
  v: 1; weekStart: string; madeOn: string; newCount: NewCount; nights: Night[];
  rejected: PlanInput['rejected']; leftOpen: Day[]; touched: Day[]; fresh: FreshEntry[]; savedByUrl: Record<string, string>;
  budgetPassDone: boolean;
  /** New recipes the budget pass traded away: never offered again in this draft. */
  spent: string[];
  /** What the questions were answered with; a draft made before them has none. */
  answers?: PlanAnswers;
}

export const draftKey = (householdId: string, weekStart: string): string => `plan:${householdId}:${weekStart}`;

export const NEW_COUNT_KEY = 'basket:plan-new-count';

// ---------------------------------------------------------------------------------------------------------------
// The shape

/** Every key of a full record, so a value added to the type and not here fails to compile. */
const keysOf = <K extends string>(r: Record<K, unknown>): [K, ...K[]] => Object.keys(r) as [K, ...K[]];

const DAYS: Record<Day, true> = { sun: true, mon: true, tue: true, wed: true, thu: true, fri: true, sat: true };
const POINT_KEYS: Record<PointKey, true> = {
  all_liked: true, most_liked: true, favorite: true, regular: true, rested: true, shares: true, cost: true, over_budget: true,
  over_cushion: true, wont_eat: true, no_swap: true, same_protein: true, same_cuisine: true, quick: true, new: true,
  use_up: true, sale: true,
};
const NIGHT_ANSWERS: Record<NightAnswer, true> = { cook: true, quick: true, off: true };
const OPEN_WHY: Record<OpenWhy, true> = { none_quick: true, none_left: true, chosen: true };

const DaySchema = z.enum(keysOf(DAYS));
const PointSchema = z.object({
  key: z.enum(keysOf(POINT_KEYS)),
  points: z.number(),
  foods: z.array(z.string()).optional(),
  day: DaySchema.optional(),
  people: z.array(z.string()).optional(),
  cents: z.number().optional(),
  protein: z.enum(keysOf<Protein>(PROTEIN_LABEL)).optional(),
  cuisine: z.enum(CUISINES as [Cuisine, ...Cuisine[]]).optional(),
  taste: z.enum(TASTES).optional(),
  side: z.enum(['before', 'after']).optional(),
  quick: z.enum(keysOf<QuickReason>(QUICK_LABEL)).optional(),
  lastHad: z.string().nullable().optional(),
});
const NightSchema = z.discriminatedUnion('kind', [
  z.object({
    day: DaySchema, kind: z.literal('draft'), mealId: z.string().min(1), isNew: z.boolean(), points: z.array(PointSchema),
    addsCents: z.number().nullable(), exhausted: z.literal(true).optional(),
  }),
  z.object({ day: DaySchema, kind: z.literal('open'), why: z.enum(keysOf(OPEN_WHY)) }),
]);

const LikesSchema = z.object({
  tastes: z.array(z.enum(TASTES)).max(TASTES.length),
  cravings: z.array(z.string().min(1).max(LIKE_CHARS)).max(MAX_CRAVINGS),
  avoid: z.array(z.string().min(1).max(LIKE_CHARS)).max(MAX_AVOID),
});

const StoredDraftSchema = z.object({
  v: z.literal(1),
  weekStart: z.string(),
  madeOn: z.string(),
  newCount: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(ALL_NEW)]),
  nights: z.array(NightSchema).max(7),
  rejected: z.partialRecord(DaySchema, z.array(z.string())),
  leftOpen: z.array(DaySchema).max(7),
  touched: z.array(DaySchema).max(7),
  fresh: z.array(z.object({ option: RecipeOptionSchema, draft: RecipeDraftSchema })),
  savedByUrl: z.record(z.string(), z.string()),
  budgetPassDone: z.boolean(),
  spent: z.array(z.string()).max(30).default([]), // drafts stored before it have none
  answers: z.object({
    nights: z.partialRecord(DaySchema, z.enum(keysOf(NIGHT_ANSWERS))), shopLess: z.boolean(), likes: LikesSchema.optional(),
    picks: z.array(z.object({ personId: z.string(), mealId: z.string() })).max(20).optional(),
  }).optional(),
});

// ---------------------------------------------------------------------------------------------------------------
// Storage: every call is wrapped, so private mode or a full disk never breaks the screen.

function pick(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function remove(s: Storage, key: string): void {
  try {
    s.removeItem(key);
  } catch {
    // Nothing more to do.
  }
}

/**
 * The draft kept for this household's week, made today. A rejected value (other version, week or day, or a broken
 * shape) is removed from storage and gives null.
 */
export function loadStored(householdId: string, weekStart: string, today: string, storage?: Storage | null): StoredDraft | null {
  const s = pick(storage);
  if (!s) return null;
  const key = draftKey(householdId, weekStart);
  let raw: string | null;
  try {
    raw = s.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let value: unknown;
  try {
    // Saved through lib/drafts.ts: { savedAt, value }.
    const envelope: unknown = JSON.parse(raw);
    value = envelope !== null && typeof envelope === 'object' ? (envelope as { value?: unknown }).value : undefined;
  } catch {
    value = undefined;
  }
  const parsed = StoredDraftSchema.safeParse(value);
  if (!parsed.success || parsed.data.weekStart !== weekStart || parsed.data.madeOn !== today) {
    remove(s, key);
    return null;
  }
  const d: StoredDraft = parsed.data;
  return d;
}

export function saveStored(householdId: string, d: StoredDraft): void {
  saveDraft(draftKey(householdId, d.weekStart), d);
}

export function clearStored(householdId: string, weekStart: string): void {
  clearDraft(draftKey(householdId, weekStart));
}

/** How many new recipes the household last asked for on this phone: '0'…'3' or '7' (every night), 1 when unset or not a count. */
export function readNewCount(storage?: Storage | null): NewCount {
  try {
    const raw = pick(storage)?.getItem(NEW_COUNT_KEY);
    return raw === '0' ? 0 : raw === '2' ? 2 : raw === '3' ? 3 : raw === String(ALL_NEW) ? ALL_NEW : 1;
  } catch {
    return 1;
  }
}

export function writeNewCount(n: NewCount, storage?: Storage | null): void {
  try {
    pick(storage)?.setItem(NEW_COUNT_KEY, String(n));
  } catch {
    // Not saving is fine.
  }
}

/** What this household last said it likes, on this phone. Signing out removes it, as it does the count. */
export const likesKey = (householdId: string): string => `basket:plan-likes:${householdId}`;

const KeptLikesSchema = LikesSchema.extend({ weekStart: z.string() });

/** The cuisines picked last time; the cravings and what was left out too, while it is still the same week. */
export function readLikes(householdId: string, weekStart: string, storage?: Storage | null): Likes {
  try {
    const kept = KeptLikesSchema.safeParse(JSON.parse(pick(storage)?.getItem(likesKey(householdId)) ?? 'null'));
    if (!kept.success) return NO_LIKES;
    const { tastes, cravings, avoid } = kept.data;
    return kept.data.weekStart === weekStart ? { tastes, cravings, avoid } : { ...NO_LIKES, tastes };
  } catch {
    return NO_LIKES;
  }
}

export function writeLikes(householdId: string, weekStart: string, likes: Likes, storage?: Storage | null): void {
  try {
    pick(storage)?.setItem(likesKey(householdId), JSON.stringify({ ...likes, weekStart }));
  } catch {
    // Not saving is fine.
  }
}
