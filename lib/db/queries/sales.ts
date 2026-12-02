import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { StoreRow } from '@/lib/domain/sales';
import type { Quantity } from '@/lib/domain/types';

type Sb = SupabaseClient<Database>;

const UPC = /^[0-9]{13}$/;
const BASE_OF: Record<Quantity['kind'], Quantity['base']> = { mass: 'g', volume: 'ml', count: 'each' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const wholeCents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** A stored size as a Quantity, or null when it is anything else. */
function sizeOf(v: unknown): Quantity | null {
  if (!isRecord(v)) return null;
  const { amount, kind, base, countUnit } = v;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !(amount > 0)) return null;
  if (kind !== 'mass' && kind !== 'volume' && kind !== 'count') return null;
  if (base !== BASE_OF[kind]) return null;
  if (countUnit !== undefined && typeof countUnit !== 'string') return null;
  const q: Quantity = { amount, kind, base: BASE_OF[kind] };
  return countUnit === undefined ? q : { ...q, countUnit };
}

/** store_sales rows as StoreRows. A row without a 13-digit UPC, a positive regular price or a known sold_by is dropped. */
export function parseStoreRows(raw: unknown): StoreRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): StoreRow[] => {
    if (!isRecord(r)) return [];
    const { food, upc, name, size_text, size, sold_by, regular_cents, promo_cents, seen_on, history } = r;
    if (typeof food !== 'string' || !food || typeof name !== 'string' || typeof seen_on !== 'string') return [];
    if (typeof upc !== 'string' || !UPC.test(upc)) return [];
    if (sold_by !== 'UNIT' && sold_by !== 'WEIGHT') return [];
    if (!wholeCents(regular_cents)) return [];
    return [
      {
        food,
        upc,
        name,
        sizeText: typeof size_text === 'string' ? size_text : '',
        size: sizeOf(size),
        soldBy: sold_by,
        regularCents: regular_cents,
        promoCents: wholeCents(promo_cents) ? promo_cents : null,
        seenOn: seen_on,
        history: Array.isArray(history) ? history.filter(wholeCents) : [],
      },
    ];
  });
}

/** This ad week's products at the household's store, with their earlier weeks. [] with no store or no prices yet. Throws Error(code) on an rpc error (P17: never the message). */
export async function listStoreSales(sb: Sb, householdId: string): Promise<StoreRow[]> {
  const { data, error } = await sb.rpc('store_sales', { h: householdId });
  if (error) throw new Error(error.code || 'rpc_error');
  return parseStoreRows(data);
}
