// The offline copy of the store's prices: the last answer this phone read for this household, so the sales can be
// shown offline as what they are (prices from that day). Every call is wrapped: private mode and a full disk must
// never break the week.
import { parseStoreRows } from '@/lib/db/queries/sales';
import type { StoreRow } from '@/lib/domain/sales';

export const salesKey = (householdId: string): string => `basket:sales:${householdId}`;

export interface CachedSales {
  locationId: string;
  rows: StoreRow[];
}

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' || localStorage === null ? null : localStorage;
  } catch {
    return null;
  }
}

/** A row in the read's own shape, so the way back goes through the same parser as the read. */
const raw = (r: StoreRow) => ({
  food: r.food,
  upc: r.upc,
  name: r.name,
  size_text: r.sizeText,
  size: r.size,
  sold_by: r.soldBy,
  regular_cents: r.regularCents,
  promo_cents: r.promoCents,
  seen_on: r.seenOn,
  history: r.history,
});

export function saveSales(householdId: string, value: CachedSales): void {
  try {
    store()?.setItem(salesKey(householdId), JSON.stringify({ locationId: value.locationId, rows: value.rows.map(raw) }));
  } catch {
    // Not saving is fine.
  }
}

export function loadSales(householdId: string): CachedSales | null {
  try {
    const text = store()?.getItem(salesKey(householdId));
    if (!text) return null;
    const v = JSON.parse(text) as { locationId?: unknown; rows?: unknown } | null;
    if (!v || typeof v.locationId !== 'string' || !v.locationId || !Array.isArray(v.rows)) return null;
    return { locationId: v.locationId, rows: parseStoreRows(v.rows) };
  } catch {
    return null;
  }
}
