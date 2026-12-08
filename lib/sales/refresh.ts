import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/db/types';
import type { Candidate } from '@/lib/domain/packages';
import { words } from '@/lib/domain/words';
import { KrogerHttpError } from '@/lib/kroger/http';
import { mapLimit } from '@/lib/kroger/matches';
import { searchProducts, toCandidates } from '@/lib/kroger/products';
import { isKrogerConfigured } from '@/lib/kroger/token';
import { BASKET, basketEntry, type BasketFood } from './basket';

// The weekly basket check: looks up this ad week's due (store, food) pairs at Fred Meyer and writes what it found.
// Called only by /api/cron/basket, with the single-use token that route has just claimed. Every lookup is counted
// (basket_spend) before it runs. Logs counts and error codes only: never the token, a Kroger token, a header or a URL.

/** Lookups in one call, at most. */
export const BATCH = 40;
/** Lookups on their way at once. */
export const PARALLEL = 6;
/** Products kept for one food at one store. */
export const MAX_PER_FOOD = 5;
/** Failures (other than a refusal or a miss) that end the call. */
export const STOP_AFTER_FAILURES = 3;
/** Kroger refusing us (rate, auth, edge blocks): stop the whole call. */
export const STOP_STATUSES: ReadonlySet<number> = new Set([401, 403, 408, 409, 425, 429]);
/** The only answers that mean "this store has nothing for this food": a miss, held for 2 days (P10). */
export const MISS_STATUSES: ReadonlySet<number> = new Set([400, 404]);

export type RefreshStop = 'done' | 'backoff' | 'limit' | 'none_due' | 'not_configured';
export interface RefreshResult {
  looked: number;
  wrote: number;
  missed: number;
  failed: number;
  stopped: RefreshStop;
}

type Sb = SupabaseClient<Database>;

/** The row basket_write reads (jsonb_to_recordset, camelCase keys). */
interface PriceRow {
  food: string;
  upc: string;
  name: string;
  sizeText: string;
  size: Json;
  soldBy: 'UNIT' | 'WEIGHT';
  regularCents: number;
  promoCents: number | null;
}

/** Words with no accents, so a label's "Jalapeño" and the food's "jalapeno" are the same word. */
const plainWords = (s: string): string[] => words(s.normalize('NFD').replace(/\p{M}/gu, ''));

/** A candidate kept for a food: relevant to entry.match ?? entry.food, in stock, and no `avoid` word in its name. */
export function keeps(entry: BasketFood, c: Candidate): boolean {
  if (!c.inStock) return false;
  const name = plainWords(c.name);
  if (!plainWords(entry.match ?? entry.food).every((w) => name.includes(w))) return false;
  const avoid = new Set(plainWords((entry.avoid ?? []).join(' ')));
  return !name.some((w) => avoid.has(w));
}

const rowOf = (food: string, c: Candidate): PriceRow => ({
  food,
  upc: c.upc,
  name: c.name,
  sizeText: c.sizeText,
  size: (c.size ?? null) as unknown as Json,
  soldBy: c.soldBy,
  regularCents: c.regularCents,
  promoCents: c.promoCents,
});

export async function refreshBasket(
  sb: Sb,
  token: string,
  o: { only?: string; search?: typeof searchProducts } = {},
): Promise<RefreshResult> {
  const search = o.search ?? searchProducts;
  const result: RefreshResult = { looked: 0, wrote: 0, missed: 0, failed: 0, stopped: 'done' };
  const finish = (stopped: RefreshStop): RefreshResult => {
    result.stopped = stopped;
    console.info('basket check', { ...result });
    return result;
  };

  if (!isKrogerConfigured()) return finish('not_configured');

  const dueRes = await sb.rpc('basket_due', {
    token,
    foods: BASKET.map((f) => f.food),
    max_rows: BATCH,
    only_loc: o.only ?? null,
  });
  if (dueRes.error) throw new Error(`due ${dueRes.error.code}`);
  const due = (dueRes.data ?? []).slice(0, BATCH);
  if (due.length === 0) return finish('none_due');

  // Count every lookup before any runs.
  const spendRes = await sb.rpc('basket_spend', { token, n: due.length });
  if (spendRes.error) throw new Error(`spend ${spendRes.error.code}`);
  if (spendRes.data !== true) return finish('limit');

  let stop: RefreshStop | null = null;
  const rows = new Map<string, PriceRow[]>();
  const missed = new Map<string, string[]>();
  const add = <T>(m: Map<string, T[]>, loc: string, v: T[]) => m.set(loc, [...(m.get(loc) ?? []), ...v]);

  await mapLimit(due, PARALLEL, async ({ location_id: loc, food }) => {
    if (stop) return;
    const entry = basketEntry(food);
    if (!entry) return; // basket_due only returns foods it was given; never looked up, so neither written nor missed
    result.looked++;
    try {
      const kept = toCandidates(await search(entry.term, loc), entry.match ?? entry.food)
        .filter((c) => keeps(entry, c))
        .slice(0, MAX_PER_FOOD);
      if (kept.length === 0) {
        result.missed++;
        add(missed, loc, [food]);
      } else {
        // Rows carry the basket food, never the search term.
        add(rows, loc, kept.map((c) => rowOf(entry.food, c)));
      }
    } catch (e) {
      if (e instanceof KrogerHttpError && STOP_STATUSES.has(e.status)) {
        result.failed++;
        stop = 'backoff';
      } else if (e instanceof KrogerHttpError && MISS_STATUSES.has(e.status)) {
        result.missed++;
        add(missed, loc, [food]);
      } else {
        result.failed++;
        if (result.failed >= STOP_AFTER_FAILURES) stop = 'backoff';
      }
    }
  });

  const stores = [...new Set([...rows.keys(), ...missed.keys()])];
  for (const loc of stores) {
    const w = await sb.rpc('basket_write', {
      token,
      loc,
      rows: (rows.get(loc) ?? []) as unknown as Json,
      missed: missed.get(loc) ?? [],
    });
    if (w.error) throw new Error(`write ${w.error.code}`);
    result.wrote += Number(w.data) || 0;
  }

  return finish(stop ?? 'done');
}
