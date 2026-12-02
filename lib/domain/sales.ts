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
  /**
   * What the dollars use (I2), set by `bestForFood`; read it through `moneyOf`. Absent: this sale's own product.
   * Another product: a real sale of the same food and kind that costs less per unit. null: a product of the same food
   * and kind that is not a real sale costs less per unit, so the sale is named with its prices but never in dollars or
   * the plan point.
   */
  money?: SaleMoney | null;
}

export interface SaleMoney {
  row: StoreRow;
  offCents: number;
}

/** The product and cents a sale's dollars use, or null when it gives none (I2). */
export function moneyOf(sale: Sale): SaleMoney | null {
  if (sale.money === undefined) return { row: sale.row, offCents: sale.offCents };
  return sale.money;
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

/** Negative when `a` is the better sale: full history first, then any earlier week over none, then the larger share off, then the lower price, then the name. */
function better(a: Sale, b: Sale): number {
  if (a.thin !== b.thin) return a.thin ? 1 : -1;
  if ((a.weeks === 0) !== (b.weeks === 0)) return a.weeks === 0 ? 1 : -1;
  const share = b.offCents * a.usualCents - a.offCents * b.usualCents;
  if (share !== 0) return share;
  if (a.saleCents !== b.saleCents) return a.saleCents - b.saleCents;
  if (a.row.name !== b.row.name) return a.row.name < b.row.name ? -1 : 1;
  return a.row.upc < b.row.upc ? -1 : a.row.upc > b.row.upc ? 1 : 0;
}

const bestOf = (sales: Sale[]): Sale | undefined => [...sales].sort(better)[0];

const organicRow = (row: StoreRow): boolean => isOrganic({ name: row.name, brand: null });

const G_PER_LB = 453.59237;

/** What a row's price is for: by the pound, or its parsed size. null when it cannot be compared. */
function unitOf(row: StoreRow): { basis: string; amount: number } | null {
  if (row.soldBy === 'WEIGHT') return { basis: 'mass', amount: G_PER_LB };
  const size = row.size;
  if (!size || !(size.amount > 0)) return null;
  return { basis: `${size.kind}:${size.countUnit ?? ''}`, amount: size.amount };
}

/** What the row costs today: its tag's promo when it is under the regular price, else the regular price. */
const todayCents = (row: StoreRow): number =>
  row.promoCents !== null && row.promoCents > 0 && row.promoCents < row.regularCents ? row.promoCents : row.regularCents;

/**
 * I2: the product the dollars use, among `rows` (one food, the household's kind): the cheapest per unit today among
 * rows of the same basis as the sale. The sale itself (undefined), another real sale, or null when that row is not a
 * real sale.
 */
function moneyFor(sale: Sale, rows: StoreRow[]): SaleMoney | null | undefined {
  const unit = unitOf(sale.row);
  if (!unit) return undefined;
  let cheapest: { row: StoreRow; cents: number; amount: number } | null = null;
  for (const row of rows) {
    const u = unitOf(row);
    if (!u || u.basis !== unit.basis || row === sale.row) continue;
    const cents = todayCents(row);
    // cents / amount < cheapest.cents / cheapest.amount, without dividing.
    if (!cheapest || cents * cheapest.amount < cheapest.cents * u.amount) cheapest = { row, cents, amount: u.amount };
  }
  if (!cheapest || !(cheapest.cents * unit.amount < sale.saleCents * cheapest.amount)) return undefined;
  const other = saleOf(cheapest.row);
  return other ? { row: other.row, offCents: other.offCents } : null;
}

/** One sale per food, first-seen order (P7). The kind the household buys stands first; another kind only when it has none. */
export function bestForFood(rows: StoreRow[], organicFirst: (food: string) => boolean): Sale[] {
  const byFood = new Map<string, { rows: StoreRow[]; sales: Sale[] }>();
  for (const row of rows) {
    const entry = byFood.get(row.food) ?? { rows: [], sales: [] };
    if (!byFood.has(row.food)) byFood.set(row.food, entry);
    entry.rows.push(row);
    const sale = saleOf(row);
    if (sale) entry.sales.push(sale);
  }
  const out: Sale[] = [];
  for (const [food, { rows: foodRows, sales }] of byFood) {
    if (sales.length === 0) continue;
    const organic = organicFirst(food);
    const preferred = bestOf(sales.filter((s) => organicRow(s.row) === organic));
    if (preferred) {
      // I2: the dollars use the cheapest product per unit of this food within the household's kind.
      const money = moneyFor(preferred, foodRows.filter((r) => organicRow(r) === organic));
      out.push({ ...preferred, kindMiss: false, ...(money === undefined ? {} : { money }) });
    } else out.push({ ...(bestOf(sales) as Sale), kindMiss: true });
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
