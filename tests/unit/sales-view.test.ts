// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { StoreRow } from '@/lib/domain/sales';
import type { Person } from '@/lib/domain/types';
import { loadSales, saveSales, salesKey } from '@/lib/sales/cache';
import { allergicTo, groupIndexOf, salesView } from '@/lib/sales/view';

let upc = 2000000000000;
/** A store row; by default a real sale (299 → 199 with a steady 299 history). */
function row(food: string, o: Partial<StoreRow> = {}): StoreRow {
  return {
    food,
    upc: String(upc++),
    name: food,
    sizeText: '1 lb',
    size: { amount: 453.59237, kind: 'mass', base: 'g' },
    soldBy: 'UNIT',
    regularCents: 299,
    promoCents: 199,
    seenOn: '2026-12-02',
    history: [299, 299, 299, 299],
    ...o,
  };
}

const plain = (): boolean => false;
const base = {
  locationId: '70100112',
  rows: null as StoreRow[] | null,
  failed: false,
  offline: false,
  cached: null,
  today: '2026-12-03',
  organicFirst: plain,
};

describe('salesView: the states', () => {
  it('no_store when the household has no store', () => {
    const v = salesView({ ...base, locationId: null, rows: [row('salmon')] });
    expect(v.state).toBe('no_store');
    expect(v.sales).toEqual([]);
    expect(v.current).toBe(false);
  });
  it('loading while the read is unanswered', () => {
    expect(salesView({ ...base }).state).toBe('loading');
  });
  it('error when the read failed online', () => {
    const v = salesView({ ...base, failed: true });
    expect(v.state).toBe('error');
    expect(v.offline).toBe(false);
  });
  it('offline with a cache for the same store: the cached view, marked offline', () => {
    const cached = { locationId: '70100112', rows: [row('salmon', { seenOn: '2026-12-02' })] };
    const v = salesView({ ...base, failed: true, offline: true, cached });
    expect(v.state).toBe('ready');
    expect(v.offline).toBe(true);
    expect(v.sales.map((s) => s.food)).toEqual(['salmon']);
    expect(v.checkedOn).toBe('2026-12-02');
  });
  it("offline with another store's cache: error", () => {
    const cached = { locationId: '70100390', rows: [row('salmon')] };
    expect(salesView({ ...base, failed: true, offline: true, cached }).state).toBe('error');
  });
  it('online failure never shows the cache', () => {
    const cached = { locationId: '70100112', rows: [row('salmon')] };
    expect(salesView({ ...base, failed: true, offline: false, cached }).state).toBe('error');
  });
  it('none_yet when the store has no prices yet', () => {
    const v = salesView({ ...base, rows: [] });
    expect(v.state).toBe('none_yet');
    expect(v.checkedOn).toBeNull();
  });
  it('nothing when no tag is a real sale', () => {
    const v = salesView({ ...base, rows: [row('salmon', { promoCents: null }), row('onions', { promoCents: 289 })] });
    expect(v.state).toBe('nothing');
    expect(v.sales).toEqual([]);
    expect(v.checkedOn).toBe('2026-12-02');
  });
  it('ready in the live group order, with an allergen food last', () => {
    const rows = [row('olive oil'), row('salmon'), row('milk'), row('onions'), row('chicken thighs')];
    const allergic = (food: string): boolean => food === 'salmon';
    const v = salesView({ ...base, rows, allergic });
    expect(v.state).toBe('ready');
    expect(v.sales.map((s) => s.food)).toEqual(['chicken thighs', 'onions', 'milk', 'olive oil', 'salmon']);
    expect(v.rows).toBe(rows);
  });
});

describe('salesView: current means this ad week (or later)', () => {
  const at = (today: string, seenOn: string) => salesView({ ...base, today, rows: [row('salmon', { seenOn })] });
  it("Wednesday just after midnight with last Wednesday's rows: not current", () => {
    expect(at('2026-12-02', '2026-11-25').current).toBe(false);
  });
  it("Thursday with Wednesday's rows: current", () => {
    expect(at('2026-12-03', '2026-12-02').current).toBe(true);
  });
  it('a pinned Sunday with rows from the Wednesday after: current ("or later")', () => {
    expect(at('2026-11-29', '2026-12-02').current).toBe(true);
  });
  it('rows 15 days old: not current', () => {
    expect(at('2026-12-03', '2026-11-18').current).toBe(false);
  });
  it('checkedOn is the latest seenOn', () => {
    const v = salesView({ ...base, rows: [row('salmon', { seenOn: '2026-11-25' }), row('milk', { seenOn: '2026-12-02' })] });
    expect(v.checkedOn).toBe('2026-12-02');
    expect(v.current).toBe(true);
  });
});

describe('salesView: thin', () => {
  it('true when one of two sales has no earlier week', () => {
    const v = salesView({ ...base, rows: [row('salmon'), row('milk', { history: [] })] });
    expect(v.sales).toHaveLength(2);
    expect(v.thin).toBe(true);
  });
  it('false when every sale has full history', () => {
    expect(salesView({ ...base, rows: [row('salmon'), row('milk')] }).thin).toBe(false);
  });
  it("false for a thin sale with earlier weeks: the 'today's regular price' copy is only for a sale with none", () => {
    const v = salesView({ ...base, rows: [row('salmon', { history: [299, 299] })] });
    expect(v.sales[0].thin).toBe(true);
    expect(v.thin).toBe(false);
  });
  it('false when nothing is ready', () => {
    expect(salesView({ ...base, rows: [row('salmon', { history: [], promoCents: null })] }).thin).toBe(false);
  });
});

describe('groupIndexOf', () => {
  it('follows the list aisles: meat, then produce, then dairy, then pantry', () => {
    expect(groupIndexOf('chicken thighs')).toBeLessThan(groupIndexOf('onions'));
    expect(groupIndexOf('onions')).toBeLessThan(groupIndexOf('milk'));
    expect(groupIndexOf('milk')).toBeLessThan(groupIndexOf('olive oil'));
  });
});

describe('allergicTo', () => {
  const person = (allergies: string[]): Person => ({ id: 'p1', name: 'Ada', allergies, dislikes: [] }) as unknown as Person;
  it('is true for a food that is one of their allergies', () => {
    const allergic = allergicTo([person(['fish'])]);
    expect(allergic('salmon')).toBe(true);
    expect(allergic('onions')).toBe(false);
  });
  it('is false for everything with no people', () => {
    expect(allergicTo(null)('salmon')).toBe(false);
    expect(allergicTo([])('salmon')).toBe(false);
  });
  it('a dislike does not count', () => {
    const p = { id: 'p1', name: 'Ada', allergies: [], dislikes: ['salmon'] } as unknown as Person;
    expect(allergicTo([p])('salmon')).toBe(false);
  });
});

describe('the offline copy', () => {
  afterEach(() => localStorage.clear());
  it('is kept under basket:sales:<household>', () => {
    expect(salesKey('h1')).toBe('basket:sales:h1');
  });
  it('round-trips the rows', () => {
    const rows = [row('salmon'), row('ground beef', { soldBy: 'WEIGHT', size: null, promoCents: null, sizeText: '' })];
    saveSales('h1', { locationId: '70100112', rows });
    expect(loadSales('h1')).toEqual({ locationId: '70100112', rows });
    expect(loadSales('h2')).toBeNull();
  });
  it('drops a row that does not parse on the way back', () => {
    localStorage.setItem(
      salesKey('h1'),
      JSON.stringify({ locationId: '70100112', rows: [{ food: 'salmon', upc: 'x' }] }),
    );
    expect(loadSales('h1')).toEqual({ locationId: '70100112', rows: [] });
  });
  it('null for anything that is not a saved copy', () => {
    localStorage.setItem(salesKey('h1'), 'not json');
    expect(loadSales('h1')).toBeNull();
    localStorage.setItem(salesKey('h1'), JSON.stringify({ rows: [] }));
    expect(loadSales('h1')).toBeNull();
  });
});
