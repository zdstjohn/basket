// What "Use this week" did, handed to the week for one minute (sessionStorage), so it can say it and offer Undo.
// Every storage call is wrapped: private mode or a full disk never breaks either screen.
import type { AddResult } from '@/lib/db/queries/plan';
import type { Night } from '@/lib/domain/plan';
import { addedLine, notSavedLine, PLAN_COPY } from '@/lib/domain/plan-words';
import type { Day } from '@/lib/domain/weeks';

export const ADDED_KEY = 'basket:plan-added';
export const ADDED_MS = 60_000;

export interface AddedNote {
  /** The week the dinners went on (its first date): only that week says it. */
  weekStart: string;
  added: AddResult['added'];
  skipped: Day[];
  /** Nights that already held this same dinner: said, never undone. */
  alreadyPlanned: Day[];
  /** Nights left out at "Use this week": gone by, a dinner deleted or changed since, or a recipe that didn't save. */
  dropped: Day[];
  at: number;
}

const DAYS: readonly unknown[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] satisfies Day[];
const isDays = (v: unknown): v is Day[] => Array.isArray(v) && v.length <= 7 && v.every((d) => DAYS.includes(d));
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isAdded = (v: unknown): v is AddedNote['added'] =>
  Array.isArray(v) && v.length <= 7 && v.every((a) => !!a && isText(a.id) && isText(a.mealId) && DAYS.includes(a.day));

/** The stored note, checked by hand: the week opens with this file, and a validation library is a lot to send for one note. */
function readNote(v: unknown): AddedNote | null {
  if (typeof v !== 'object' || v === null) return null;
  const { weekStart, added, skipped, alreadyPlanned, dropped, at } = v as Record<string, unknown>;
  if (!isText(weekStart) || !isAdded(added) || typeof at !== 'number' || !Number.isFinite(at)) return null;
  if (!isDays(skipped) || !isDays(alreadyPlanned) || !isDays(dropped)) return null;
  return { weekStart, added: added.map(({ id, day, mealId }) => ({ id, day, mealId })), skipped, alreadyPlanned, dropped, at };
}

function pick(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function markAdded(n: AddedSoFar, weekStart: string, storage?: Storage | null, now: number = Date.now()): void {
  const note: AddedNote = {
    weekStart, added: n.added, skipped: n.skipped, alreadyPlanned: n.alreadyPlanned, dropped: n.dropped, at: now,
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
  const note = readNote(value);
  // A note from the future (the clock moved back) counts as old: it is never kept for ever.
  if (!note || now - note.at >= ADDED_MS || note.at > now) {
    clearAdded(s);
    return null;
  }
  return note;
}

// ---------------------------------------------------------------------------------------------------------------
// A save that failed part way (I1): the nights that went in stay in; a retry adds the rest, and one note says both.

export type AddedSoFar = Omit<AddedNote, 'at' | 'weekStart'>;

const onWeek = (a: AddedSoFar): Set<Day> => new Set([...a.added.map((x) => x.day), ...a.skipped, ...a.alreadyPlanned]);

/** The draft's nights still to add: every night but those an earlier try already put on the week (or found taken). */
export function stillToAdd(nights: Night[], soFar: AddedSoFar | null): Night[] {
  if (!soFar) return nights;
  const done = onWeek(soFar);
  return nights.filter((n) => !done.has(n.day));
}

/** Both tries as one note. A night left open by the first and added by the second is no longer said as left open. */
export function mergeAdded(a: AddedSoFar | null, b: AddedSoFar): AddedSoFar {
  if (!a) return b;
  const merged = {
    added: [...a.added, ...b.added],
    skipped: [...a.skipped, ...b.skipped],
    alreadyPlanned: [...a.alreadyPlanned, ...b.alreadyPlanned],
  };
  const done = onWeek({ ...merged, dropped: [] });
  const dropped = [...new Set([...a.dropped, ...b.dropped])].filter((d) => !done.has(d));
  return { ...merged, dropped };
}

/** An add that put something on the week, or found a night taken: the week is read again, so the draft shows it (R2). */
export const changedWeek = (r: AddedSoFar): boolean => r.added.length > 0 || r.skipped.length > 0 || r.alreadyPlanned.length > 0;

/**
 * What the screen says after a try that failed: the dinners that went in, and the error. A failed recipe save names
 * only its nights still drafted; with none left (left open, or gone) there is no error, so Use is never stuck under a
 * stale banner (R1). Any other failure, or a failed save with nothing added, says the plain line while a night is still
 * drafted to add.
 */
export function saveNotice(o: { error: boolean; failed: Day[]; nights: Night[]; soFar: AddedSoFar | null }): {
  summary: { strong: string; rest: string | null } | null;
  error: string | null;
} {
  const summary = o.soFar && o.soFar.added.length > 0 ? addedLine({ ...o.soFar, added: o.soFar.added.map((a) => a.day) }) : null;
  if (!o.error) return { summary, error: null };
  const drafted = new Set(o.nights.filter((n) => n.kind === 'draft').map((n) => n.day));
  // With no drafted night left (the week came back full, as after an answer lost on the way back), there is nothing to
  // try again: the error would only sit over a Use that is off.
  if (o.failed.length === 0) return { summary, error: drafted.size > 0 ? PLAN_COPY.saveFailed : null };
  const left = o.failed.filter((d) => drafted.has(d));
  if (left.length === 0) return { summary, error: null };
  return { summary, error: summary ? notSavedLine(left) : PLAN_COPY.saveFailed };
}
