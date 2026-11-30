import { useCallback, useSyncExternalStore } from 'react';
import type { MealRow } from '@/lib/db/rows';

type Needs = Pick<MealRow, 'id' | 'source_url' | 'facts_checked_at' | 'steps'>;

const MAX_PER_CALL = 3;
/** Meals already asked about in this visit: a screen never asks twice. An id joins it when its request starts. */
const attempted = new Set<string>();
/** Meals a running or waiting fill has picked but not asked about yet, so two calls never pick the same meal. */
const reserved = new Set<string>();
const fetching = new Set<string>();
const listeners = new Set<() => void>();
/** The fill that is running now; another call waits for it, so only one request is ever out. */
let running: Promise<void> | null = null;
/** After a 429, nothing is asked before this time (ms since the epoch), on any screen, for this visit. */
let slowedUntil = 0;

const DEFAULT_WAIT_MS = 60_000;
const MAX_WAIT_MS = 3_600_000;

/** The server said "too many reads": wait `ms` before asking again. */
export class SlowDown extends Error {
  constructor(readonly ms: number) {
    super('slow_down');
    this.name = 'SlowDown';
  }
}

/** Retry-After as seconds or an HTTP date; a minute when it is missing or makes no sense, an hour at most. */
function waitFrom(retryAfter: string | null): number {
  if (retryAfter !== null) {
    const text = retryAfter.trim();
    const ms = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - Date.now();
    if (Number.isFinite(ms) && ms > 0) return Math.min(ms, MAX_WAIT_MS);
  }
  return DEFAULT_WAIT_MS;
}

const emit = () => {
  for (const l of listeners) l();
};

/** Meals saved with a link before facts were kept: a source link, never checked, and no steps. */
export function mealsNeedingFacts(rows: Needs[]): string[] {
  return rows.filter((m) => m.source_url && m.facts_checked_at === null && m.steps === null).map((m) => m.id);
}

/** Asks the server to read one meal's recipe page. Throws when the request got no answer (offline), or SlowDown on a 429. */
export async function postFacts(id: string): Promise<{ found: boolean }> {
  const res = await fetch('/api/meals/facts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mealId: id }),
  });
  // Too many reads this hour: stop, and wait as long as the server says.
  if (res.status === 429) throw new SlowDown(waitFrom(res.headers.get('retry-after')));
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
 * network error (or 429); the meals it never reached may be asked about later. After a 429 it asks nothing until the
 * server's Retry-After has passed, and the refused meal is asked again then. Resolves to how many were found;
 * never rejects.
 */
export async function fillFacts(ids: string[], post = postFacts): Promise<number> {
  if (Date.now() < slowedUntil) return 0;
  const picked = ids.filter((id) => !attempted.has(id) && !reserved.has(id)).slice(0, MAX_PER_CALL);
  if (picked.length === 0) return 0;
  for (const id of picked) reserved.add(id);
  while (running) await running;
  // The fill this one waited for may have been told to slow down.
  if (Date.now() < slowedUntil) {
    for (const id of picked) reserved.delete(id);
    return 0;
  }
  let release!: () => void;
  running = new Promise<void>((r) => (release = r));
  let found = 0;
  try {
    for (const id of picked) {
      reserved.delete(id);
      attempted.add(id);
      fetching.add(id);
      emit();
      try {
        if ((await post(id)).found) found++;
      } catch (e) {
        if (e instanceof SlowDown) {
          slowedUntil = Date.now() + e.ms;
          attempted.delete(id); // refused, not read: it is asked about again once the wait is over
        }
        break;
      } finally {
        fetching.delete(id);
        emit();
      }
    }
  } finally {
    // Ids never reached (after a network error) stay free for a later call.
    for (const id of picked) reserved.delete(id);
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
