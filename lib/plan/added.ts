// What "Use this week" did, handed to This week for one minute (sessionStorage), so it can say it and offer Undo.
// Every storage call is wrapped: private mode or a full disk never breaks either screen.
import { z } from 'zod';
import type { AddResult } from '@/lib/db/queries/plan';
import type { Day } from '@/lib/domain/weeks';

export const ADDED_KEY = 'basket:plan-added';
export const ADDED_MS = 60_000;

export interface AddedNote {
  added: AddResult['added'];
  skipped: Day[];
  /** Nights that already held this same dinner: said, never undone. */
  alreadyPlanned: Day[];
  /** Nights left out at "Use this week": gone by, a dinner deleted or changed since, or a recipe that didn't save. */
  dropped: Day[];
  at: number;
}

const DaySchema = z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
const NoteSchema = z.object({
  added: z.array(z.object({ id: z.string().min(1), day: DaySchema, mealId: z.string().min(1) })).max(7),
  skipped: z.array(DaySchema).max(7),
  alreadyPlanned: z.array(DaySchema).max(7),
  dropped: z.array(DaySchema).max(7),
  at: z.number(),
});

function pick(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function markAdded(n: Omit<AddedNote, 'at'>, storage?: Storage | null, now: number = Date.now()): void {
  const note: AddedNote = {
    added: n.added, skipped: n.skipped, alreadyPlanned: n.alreadyPlanned, dropped: n.dropped, at: now,
  };
  try {
    pick(storage)?.setItem(ADDED_KEY, JSON.stringify(note));
  } catch {
    // Not saying it is fine: the dinners are on the week.
  }
}

export function clearAdded(storage?: Storage | null): void {
  try {
    pick(storage)?.removeItem(ADDED_KEY);
  } catch {
    // Nothing more to do.
  }
}

/** The note, kept until it is a minute old; then (or when it does not check out) removed, and null. */
export function readAdded(storage?: Storage | null, now: number = Date.now()): AddedNote | null {
  const s = pick(storage);
  if (!s) return null;
  let raw: string | null;
  try {
    raw = s.getItem(ADDED_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = undefined;
  }
  const parsed = NoteSchema.safeParse(value);
  // A note from the future (the clock moved back) counts as old: it is never kept for ever.
  if (!parsed.success || now - parsed.data.at >= ADDED_MS || parsed.data.at > now) {
    clearAdded(s);
    return null;
  }
  return parsed.data;
}
