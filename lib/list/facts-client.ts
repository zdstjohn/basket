import { useCallback, useSyncExternalStore } from 'react';
import type { MealRow } from '@/lib/db/rows';

type Needs = Pick<MealRow, 'id' | 'source_url' | 'facts_checked_at' | 'steps'>;

const MAX_PER_CALL = 3;
/** Meals already asked about in this visit: a screen never asks twice. */
const attempted = new Set<string>();
const fetching = new Set<string>();
const listeners = new Set<() => void>();
/** The fill that is running now; another call waits for it, so only one request is ever out. */
let running: Promise<void> | null = null;

const emit = () => {
  for (const l of listeners) l();
};

/** Meals saved with a link before facts were kept: a source link, never checked, and no steps. */
export function mealsNeedingFacts(rows: Needs[]): string[] {
  return rows.filter((m) => m.source_url && m.facts_checked_at === null && m.steps === null).map((m) => m.id);
}

/** Asks the server to read one meal's recipe page. Throws only when the request never got an answer (offline). */
export async function postFacts(id: string): Promise<{ found: boolean }> {
  const res = await fetch('/api/meals/facts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mealId: id }),
  });
  if (!res.ok) return { found: false };
  try {
    const body = (await res.json()) as { found?: unknown };
    return { found: body.found === true };
  } catch {
    return { found: false };
  }
}

/**
 * Browser only. Fills in facts for at most three of `ids` not yet asked about, one at a time, stopping at the first
 * network error. Resolves to how many were found; never rejects.
 */
export async function fillFacts(ids: string[], post = postFacts): Promise<number> {
  const picked = ids.filter((id) => !attempted.has(id)).slice(0, MAX_PER_CALL);
  if (picked.length === 0) return 0;
  for (const id of picked) attempted.add(id);
  while (running) await running;
  let release!: () => void;
  running = new Promise<void>((r) => (release = r));
  let found = 0;
  try {
    for (const id of picked) {
      fetching.add(id);
      emit();
      try {
        if ((await post(id)).found) found++;
      } catch {
        break;
      } finally {
        fetching.delete(id);
        emit();
      }
    }
  } finally {
    running = null;
    release();
  }
  return found;
}

/** True while that meal's request is in flight. */
export function isFetching(id: string): boolean {
  return fetching.has(id);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `isFetching` as a hook. */
export function useFactsFetching(id: string): boolean {
  const snapshot = useCallback(() => fetching.has(id), [id]);
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
