import { isOrganic } from './organic';
import type { Quantity } from './types';

// The one sale rule (family phase d). A food is "on sale" only through `saleOf`: the tag must be at least 10% under
// what the product usually costs at this store. Pure: whole cents in, whole cents out.

/** One product the weekly basket check saw at the household's store, with its earlier weeks. */
export interface StoreRow {
  food: string;
  upc: string;
  name: string;
  sizeText: string;
  size: Quantity | null;
  soldBy: 'UNIT' | 'WEIGHT';
  regularCents: number;
  promoCents: number | null;
  seenOn: string;
  /** The lowest price in each earlier week, oldest first. */
  history: number[];
}

export interface Sale {
  food: string;
  row: StoreRow;
  saleCents: number;
  usualCents: number;
  offCents: number;
  /** Fewer than MIN_WEEKS earlier weeks. The usual price is still the median of those weeks; with none, today's regular price. */
  thin: boolean;
  weeks: number;
  /** The product is not the kind this household buys (organic for a Prefer-organic household's organic-kind food, plain otherwise): named, never in dollars or the plan point. */
  kindMiss: boolean;
}

export const MIN_WEEKS = 4;

/** The middle value; for an even count, the mean of the two middle values rounded half up. 0 for none. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid] : Math.floor((v[mid - 1] + v[mid] + 1) / 2);
}

/** The Wednesday on or before this date (mirrors SQL ad_week_start). */
export function adWeekStart(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  const back = (d.getUTCDay() + 4) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

/** The row's sale, or null when its tag is not a real sale. `kindMiss` is false here; `bestForFood` sets it. */
export function saleOf(row: StoreRow): Sale | null {
  const promo = row.promoCents;
  if (promo === null || !(promo > 0) || !(promo < row.regularCents)) return null;
  const weeks = row.history.length;
  const thin = weeks < MIN_WEEKS;
  // Any earlier week we watched sets the usual price (a tag there every week is not a sale); only a product with no
  // earlier week at all is compared with the tag's own regular price.
  const usual = weeks === 0 ? row.regularCents : median(row.history);
  if (promo * 10 > usual * 9) return null;
  return {
    food: row.food,
    row,
    saleCents: promo,
    usualCents: usual,
    // The saving is never more than the tag itself takes off (P25).
    offCents: Math.min(usual, row.regularCents) - promo,
    thin,
    weeks,
    kindMiss: false,
  };
}

/** Negative when `a` is the better sale: full history first, then the larger share off, then the lower price, then the name. */
function better(a: Sale, b: Sale): number {
  if (a.thin !== b.thin) return a.thin ? 1 : -1;
  const share = b.offCents * a.usualCents - a.offCents * b.usualCents;
  if (share !== 0) return share;
  if (a.saleCents !== b.saleCents) return a.saleCents - b.saleCents;
  if (a.row.name !== b.row.name) return a.row.name < b.row.name ? -1 : 1;
  return a.row.upc < b.row.upc ? -1 : a.row.upc > b.row.upc ? 1 : 0;
}

const bestOf = (sales: Sale[]): Sale | undefined => [...sales].sort(better)[0];

const organicRow = (row: StoreRow): boolean => isOrganic({ name: row.name, brand: null });

/** One sale per food, first-seen order (P7). The kind the household buys stands first; another kind only when it has none. */
export function bestForFood(rows: StoreRow[], organicFirst: (food: string) => boolean): Sale[] {
  const byFood = new Map<string, Sale[]>();
  for (const row of rows) {
    const list = byFood.get(row.food) ?? [];
    if (!byFood.has(row.food)) byFood.set(row.food, list);
    const sale = saleOf(row);
    if (sale) list.push(sale);
  }
  const out: Sale[] = [];
  for (const [food, sales] of byFood) {
    if (sales.length === 0) continue;
    const organic = organicFirst(food);
    const preferred = bestOf(sales.filter((s) => organicRow(s.row) === organic));
    if (preferred) out.push({ ...preferred, kindMiss: false });
    else out.push({ ...(bestOf(sales) as Sale), kindMiss: true });
  }
  return out;
}

/** groupIndex order, then larger offCents, then food; foods for which `last` is true go last, in the same order. */
export function orderSales(sales: Sale[], groupIndex: (food: string) => number, last?: (food: string) => boolean): Sale[] {
  const isLast = (s: Sale): number => (last?.(s.food) ? 1 : 0);
  return [...sales].sort(
    (a, b) =>
      isLast(a) - isLast(b) ||
      groupIndex(a.food) - groupIndex(b.food) ||
      b.offCents - a.offCents ||
      (a.food < b.food ? -1 : a.food > b.food ? 1 : 0),
  );
}
