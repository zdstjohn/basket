// One sales read, as every place that shows sales sees it (family phase d). Pure: no database, no React.
import { findFlags } from '@/lib/domain/flags';
import { adWeekStart, bestForFood, orderSales, type Sale, type StoreRow } from '@/lib/domain/sales';
import type { Person } from '@/lib/domain/types';
import { groupFor, GROUPS } from '@/lib/list/groups';
import { roleOf } from './basket';
import type { CachedSales } from './cache';

export type SalesState = 'no_store' | 'loading' | 'none_yet' | 'nothing' | 'ready' | 'error';

export interface SalesView {
  state: SalesState;
  sales: Sale[];
  rows: StoreRow[];
  checkedOn: string | null;
  /** The newest prices are from this ad week (or later): only then are there "sales" anywhere but this screen (P3). */
  current: boolean;
  /** Ready, and a sale of the household's kind has no earlier week: only then is it compared with today's regular price. */
  thin: boolean;
  offline: boolean;
}

/** The list aisle a food is shopped in, as an index into the aisles' walking order. */
export function groupIndexOf(food: string): number {
  return GROUPS.indexOf(groupFor(roleOf(food)));
}

/** For people: a food that is one of their allergies (findFlags on the food name). */
export function allergicTo(people: Person[] | null): (food: string) => boolean {
  if (!people || people.length === 0) return () => false;
  return (food) => findFlags([food], people).some((f) => f.kind === 'allergy');
}

const latest = (rows: StoreRow[]): string | null =>
  rows.reduce<string | null>((max, r) => (max === null || r.seenOn > max ? r.seenOn : max), null);

export function salesView(o: {
  locationId: string | null;
  rows: StoreRow[] | null;
  failed: boolean;
  offline: boolean;
  cached: CachedSales | null;
  today: string;
  organicFirst: (food: string) => boolean;
  allergic?: (food: string) => boolean;
}): SalesView {
  const none = (state: SalesState, offline = o.offline): SalesView => ({
    state, sales: [], rows: [], checkedOn: null, current: false, thin: false, offline,
  });
  // No store: no request is made, and nothing is shown as on sale.
  if (!o.locationId) return none('no_store');

  let rows: StoreRow[];
  let offline = o.offline;
  if (o.failed) {
    // Offline, the saved copy for this same store is shown as what it is: prices from the day it was read.
    if (!o.offline || !o.cached || o.cached.locationId !== o.locationId) return none('error');
    rows = o.cached.rows;
    offline = true;
  } else if (o.rows === null) {
    return none('loading');
  } else {
    rows = o.rows;
  }

  if (rows.length === 0) return { ...none('none_yet', offline), rows };
  const checkedOn = latest(rows);
  const current = checkedOn !== null && adWeekStart(checkedOn) >= adWeekStart(o.today);
  const sales = orderSales(bestForFood(rows, o.organicFirst), groupIndexOf, o.allergic);
  const state: SalesState = sales.length === 0 ? 'nothing' : 'ready';
  // SALES_COPY.thin says "compared with today's regular price": true only for a sale with no earlier week, and a
  // sale of another kind is named nowhere, so it never brings the line either.
  const thin = state === 'ready' && sales.some((s) => s.weeks === 0 && !s.kindMiss);
  return { state, sales, rows, checkedOn, current, thin, offline };
}
