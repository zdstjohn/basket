import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { Candidate } from '@/lib/domain/packages';
import type { KrogerProduct } from '@/lib/kroger/products';

const configured = vi.fn(() => true);
vi.mock('@/lib/kroger/token', async (orig) => ({
  ...(await orig<typeof import('@/lib/kroger/token')>()),
  isKrogerConfigured: () => configured(),
}));

import { KrogerHttpError } from '@/lib/kroger/http';
import { BASKET, basketEntry } from '@/lib/sales/basket';
import {
  BATCH,
  keeps,
  MAX_PER_FOOD,
  MISS_STATUSES,
  PARALLEL,
  refreshBasket,
  STOP_AFTER_FAILURES,
  STOP_STATUSES,
} from '@/lib/sales/refresh';

const TOKEN = 'ab'.repeat(32);

let upcSeq = 0;
const nextUpc = () => String(1_000_000_000_000 + ++upcSeq);

function product(
  name: string,
  o: { regular?: number; promo?: number; stock?: string; soldBy?: string; size?: string; upc?: string } = {},
): KrogerProduct {
  return {
    upc: o.upc ?? nextUpc(),
    description: name,
    brand: 'Kroger',
    items: [
      {
        size: o.size ?? '1 lb',
        soldBy: o.soldBy ?? 'UNIT',
        price: { regular: o.regular ?? 3.99, ...(o.promo !== undefined ? { promo: o.promo } : {}) },
        inventory: { stockLevel: o.stock ?? 'HIGH' },
      },
    ],
  };
}

const candidate = (name: string, more: Partial<Candidate> = {}): Candidate => ({
  upc: nextUpc(),
  name,
  brand: null,
  sizeText: '1 lb',
  size: null,
  soldBy: 'UNIT',
  regularCents: 399,
  promoCents: null,
  imageUrl: null,
  relevant: true,
  inStock: true,
  ...more,
});

type Due = { location_id: string; food: string };
type RpcResult = { data: unknown; error: { code: string; message: string } | null };

/** A stand-in Supabase client whose rpc answers from these handlers. */
function fakeSb(h: {
  due?: Due[] | ((args: Record<string, unknown>) => RpcResult);
  spend?: boolean | RpcResult;
  write?: (args: Record<string, unknown>) => RpcResult;
}) {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
    if (fn === 'basket_due') {
      if (typeof h.due === 'function') return h.due(args);
      return { data: h.due ?? [], error: null };
    }
    if (fn === 'basket_spend') {
      if (typeof h.spend === 'object') return h.spend;
      return { data: h.spend ?? true, error: null };
    }
    if (fn === 'basket_write') {
      if (h.write) return h.write(args);
      return { data: (args.rows as unknown[]).length, error: null };
    }
    throw new Error(`unexpected rpc ${fn}`);
  });
  return { sb: { rpc } as unknown as SupabaseClient<Database>, rpc };
}

const calls = (rpc: ReturnType<typeof vi.fn>, fn: string) => rpc.mock.calls.filter((c) => c[0] === fn);
const due = (loc: string, ...foods: string[]): Due[] => foods.map((food) => ({ location_id: loc, food }));

/** Every basket food once, at as many stores as needed for n pairs. */
const manyDue = (n: number): Due[] =>
  Array.from({ length: n }, (_, i) => ({ location_id: `7010${String(Math.floor(i / BASKET.length)).padStart(4, '0')}`, food: BASKET[i % BASKET.length].food }));

let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  configured.mockReturnValue(true);
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the limits', () => {
  it('are the agreed numbers', () => {
    expect(BATCH).toBe(40);
    expect(PARALLEL).toBe(6);
    expect(MAX_PER_FOOD).toBe(5);
    expect(STOP_AFTER_FAILURES).toBe(3);
    expect([...STOP_STATUSES].sort((a, b) => a - b)).toEqual([401, 403, 408, 409, 425, 429]);
    expect([...MISS_STATUSES].sort((a, b) => a - b)).toEqual([400, 404]);
  });
});

describe('refreshBasket', () => {
  it('does nothing when Kroger is not configured, not even an rpc', async () => {
    configured.mockReturnValue(false);
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk') });
    const search = vi.fn();
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toEqual({ looked: 0, wrote: 0, missed: 0, failed: 0, stopped: 'not_configured' });
    expect(rpc).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });

  it('asks for the whole basket, at most 40 rows, for every store unless told one', async () => {
    const { sb, rpc } = fakeSb({ due: [] });
    await refreshBasket(sb, TOKEN, { search: vi.fn() });
    expect(calls(rpc, 'basket_due')[0][1]).toEqual({
      token: TOKEN,
      foods: BASKET.map((f) => f.food),
      max_rows: 40,
      only_loc: null,
    });
  });

  it('sends only as only_loc', async () => {
    const { sb, rpc } = fakeSb({ due: [] });
    await refreshBasket(sb, TOKEN, { only: '70100112', search: vi.fn() });
    expect(calls(rpc, 'basket_due')[0][1]).toMatchObject({ only_loc: '70100112' });
  });

  it('stops at none_due when nothing is due: no spend, no search', async () => {
    const { sb, rpc } = fakeSb({ due: [] });
    const search = vi.fn();
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toEqual({ looked: 0, wrote: 0, missed: 0, failed: 0, stopped: 'none_due' });
    expect(calls(rpc, 'basket_spend')).toHaveLength(0);
    expect(search).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith('basket check', r);
  });

  it('stops at limit when the spend is refused: no search, no write', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk', 'eggs'), spend: false });
    const search = vi.fn();
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r.stopped).toBe('limit');
    expect(calls(rpc, 'basket_spend')[0][1]).toEqual({ token: TOKEN, n: 2 });
    expect(search).not.toHaveBeenCalled();
    expect(calls(rpc, 'basket_write')).toHaveLength(0);
  });

  it('looks up 3 pairs over 2 stores, writes once per store, and stores the basket food, never the term', async () => {
    const { sb, rpc } = fakeSb({ due: [...due('70100112', 'pasta', 'chicken thighs'), ...due('70100999', 'pasta')] });
    const search = vi.fn(async (term: string) => {
      if (term === 'penne pasta') return [product('Kroger Penne Pasta', { regular: 1.49 })];
      return [product('Boneless Skinless Chicken Thighs', { regular: 3.99, promo: 2.99, soldBy: 'WEIGHT' })];
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(search).toHaveBeenCalledTimes(3);
    expect(search).toHaveBeenCalledWith('penne pasta', '70100112');
    expect(search).toHaveBeenCalledWith('penne pasta', '70100999');
    expect(search).toHaveBeenCalledWith('chicken thighs', '70100112');
    const writes = calls(rpc, 'basket_write');
    expect(writes).toHaveLength(2);
    const byLoc = new Map(writes.map((c) => [c[1].loc as string, c[1]]));
    expect([...byLoc.keys()].sort()).toEqual(['70100112', '70100999']);
    const rows = writes.flatMap((c) => c[1].rows as { food: string }[]);
    expect(rows.map((x) => x.food).sort()).toEqual(['chicken thighs', 'pasta', 'pasta']);
    expect(rows.some((x) => x.food === 'penne pasta')).toBe(false);
    for (const w of writes) expect(w[1].token).toBe(TOKEN);
    expect(r).toEqual({ looked: 3, wrote: 3, missed: 0, failed: 0, stopped: 'done' });
  });

  it('writes rows in the shape basket_write reads (camelCase, cents)', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'chicken thighs') });
    const search = vi.fn(async () => [
      product('Heritage Farm Boneless Skinless Chicken Thighs', { upc: '0020000000101', regular: 3.99, promo: 2.99, soldBy: 'WEIGHT' }),
    ]);
    await refreshBasket(sb, TOKEN, { search });
    const [row] = calls(rpc, 'basket_write')[0][1].rows as Record<string, unknown>[];
    expect(row).toMatchObject({
      food: 'chicken thighs',
      upc: '0020000000101',
      name: 'Heritage Farm Boneless Skinless Chicken Thighs',
      sizeText: '1 lb',
      soldBy: 'WEIGHT',
      regularCents: 399,
      promoCents: 299,
    });
    expect(row).toHaveProperty('size');
  });

  it('looks up exactly 40 when 100 are due, and counts 40 before it looks', async () => {
    const { sb, rpc } = fakeSb({ due: manyDue(100) });
    const search = vi.fn(async () => []);
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(search).toHaveBeenCalledTimes(40);
    expect(calls(rpc, 'basket_spend')[0][1]).toEqual({ token: TOKEN, n: 40 });
    expect(r.looked).toBe(40);
  });

  it('counts the lookups before any of them runs', async () => {
    const order: string[] = [];
    const rpc = vi.fn(async (fn: string) => {
      order.push(fn);
      if (fn === 'basket_due') return { data: due('70100112', 'milk'), error: null };
      if (fn === 'basket_spend') return { data: true, error: null };
      return { data: 0, error: null };
    });
    const sb = { rpc } as unknown as SupabaseClient<Database>;
    const search = vi.fn(async () => {
      order.push('search');
      return [];
    });
    await refreshBasket(sb, TOKEN, { search });
    expect(order).toEqual(['basket_due', 'basket_spend', 'search', 'basket_write']);
  });

  it('marks a food missed when no candidate is kept', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk') });
    const search = vi.fn(async () => [product('Kroger Milk Chocolate Chips')]);
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toMatchObject({ looked: 1, wrote: 0, missed: 1, failed: 0, stopped: 'done' });
    const w = calls(rpc, 'basket_write')[0][1];
    expect(w.rows).toEqual([]);
    expect(w.missed).toEqual(['milk']);
  });

  it('keeps at most five products for a food', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'chicken thighs') });
    const search = vi.fn(async () => Array.from({ length: 6 }, (_, i) => product(`Chicken Thighs ${i}`)));
    await refreshBasket(sb, TOKEN, { search });
    expect(calls(rpc, 'basket_write')[0][1].rows).toHaveLength(5);
  });

  it('drops an out-of-stock product', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'chicken thighs') });
    const search = vi.fn(async () => [
      product('Gone Chicken Thighs', { stock: 'TEMPORARILY_OUT_OF_STOCK' }),
      product('Here Chicken Thighs'),
    ]);
    await refreshBasket(sb, TOKEN, { search });
    const rows = calls(rpc, 'basket_write')[0][1].rows as { name: string }[];
    expect(rows.map((x) => x.name)).toEqual(['Here Chicken Thighs']);
  });

  it('never keeps "Kroger Milk Chocolate Chips" for milk, and keeps real milk', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk') });
    const search = vi.fn(async () => [product('Kroger Milk Chocolate Chips'), product('Kroger Vitamin D Whole Milk')]);
    await refreshBasket(sb, TOKEN, { search });
    const rows = calls(rpc, 'basket_write')[0][1].rows as { name: string }[];
    expect(rows.map((x) => x.name)).toEqual(['Kroger Vitamin D Whole Milk']);
  });

  it('keeps "Kroger Black Beans" for black beans, searched as "canned black beans"', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'black beans') });
    const search = vi.fn(async () => [product('Kroger Black Beans')]);
    await refreshBasket(sb, TOKEN, { search });
    expect(search).toHaveBeenCalledWith('canned black beans', '70100112');
    const rows = calls(rpc, 'basket_write')[0][1].rows as { name: string; food: string }[];
    expect(rows).toEqual([expect.objectContaining({ name: 'Kroger Black Beans', food: 'black beans' })]);
  });

  it.each([429, 403])('stops the whole call on a %i: backoff, no further search, nothing missed', async (status) => {
    const { sb, rpc } = fakeSb({ due: manyDue(20) });
    let n = 0;
    const search = vi.fn(async () => {
      if (++n === 1) throw new KrogerHttpError('/products', status);
      await new Promise((r) => setTimeout(r, 5));
      return [];
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r.stopped).toBe('backoff');
    expect(r.failed).toBe(1);
    // Only the lookups already on their way when the refusal came (PARALLEL at once); none started after it.
    expect(search.mock.calls.length).toBeLessThanOrEqual(PARALLEL);
    const missed = calls(rpc, 'basket_write').flatMap((c) => c[1].missed as string[]);
    expect(missed).not.toContain(manyDue(20)[0].food);
  });

  it.each([429, 403])('a %i on the first pair, with the rest refused too, writes nothing and misses nothing', async (status) => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk', 'eggs', 'butter') });
    const order = ['milk', 'eggs', 'butter'];
    const search = vi.fn(async (term: string) => {
      if (term === basketEntry(order[0])!.term) throw new KrogerHttpError('/products', status);
      await new Promise((r) => setTimeout(r, 5));
      throw new KrogerHttpError('/products', status);
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r.stopped).toBe('backoff');
    expect(r.missed).toBe(0);
    expect(calls(rpc, 'basket_write')).toHaveLength(0);
  });

  it('stops before the next lookup once a refusal has come back (one at a time)', async () => {
    const { sb } = fakeSb({ due: manyDue(PARALLEL + 10) });
    // The first lookup fails at once; every other one waits, so the refusal lands before any slot frees up.
    let n = 0;
    const search = vi.fn(async () => {
      if (++n === 1) throw new KrogerHttpError('/products', 429);
      await new Promise((r) => setTimeout(r, 5));
      return [];
    });
    await refreshBasket(sb, TOKEN, { search });
    expect(search).toHaveBeenCalledTimes(PARALLEL);
  });

  it('marks a 404 missed, and a 400', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk', 'eggs') });
    const search = vi.fn(async (term: string) => {
      throw new KrogerHttpError('/products', term === 'milk' ? 404 : 400);
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toMatchObject({ missed: 2, failed: 0, stopped: 'done' });
    expect((calls(rpc, 'basket_write')[0][1].missed as string[]).sort()).toEqual(['eggs', 'milk']);
  });

  it('stops after three other failures (503s): backoff', async () => {
    const { sb, rpc } = fakeSb({ due: manyDue(20) });
    let n = 0;
    const search = vi.fn(async () => {
      n++;
      await new Promise((r) => setTimeout(r, n));
      throw new KrogerHttpError('/products', 503);
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r.stopped).toBe('backoff');
    expect(r.failed).toBeGreaterThanOrEqual(3);
    // PARALLEL on their way, plus one new lookup for each of the first two failures; none after the third.
    expect(search.mock.calls.length).toBe(PARALLEL + STOP_AFTER_FAILURES - 1);
    expect(r.missed).toBe(0);
    expect(calls(rpc, 'basket_write')).toHaveLength(0);
  });

  it('carries on through two 503s: done, failed 2, and the failed pairs are neither written nor missed', async () => {
    const { sb, rpc } = fakeSb({ due: due('70100112', 'milk', 'eggs', 'chicken thighs') });
    const search = vi.fn(async (term: string) => {
      if (term === 'chicken thighs') return [product('Chicken Thighs')];
      throw new KrogerHttpError('/products', 503);
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toEqual({ looked: 3, wrote: 1, missed: 0, failed: 2, stopped: 'done' });
    const w = calls(rpc, 'basket_write')[0][1];
    expect((w.rows as { food: string }[]).map((x) => x.food)).toEqual(['chicken thighs']);
    expect(w.missed).toEqual([]);
  });

  it('counts a thrown non-HTTP error (a timeout) as a failure', async () => {
    const { sb } = fakeSb({ due: due('70100112', 'milk') });
    const search = vi.fn(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    const r = await refreshBasket(sb, TOKEN, { search });
    expect(r).toMatchObject({ failed: 1, missed: 0, stopped: 'done' });
  });

  it('throws only the code of an rpc error, and its message never reaches the console', async () => {
    const secret = 'SECRET-DB-DETAIL token=abc';
    const { sb } = fakeSb({ due: () => ({ data: null, error: { code: '42501', message: secret } }) });
    await expect(refreshBasket(sb, TOKEN, { search: vi.fn() })).rejects.toThrow(/^due 42501$/);

    const w = fakeSb({
      due: due('70100112', 'chicken thighs'),
      write: () => ({ data: null, error: { code: 'P0001', message: secret } }),
    });
    await expect(refreshBasket(w.sb, TOKEN, { search: vi.fn(async () => [product('Chicken Thighs')]) })).rejects.toThrow(
      /^write P0001$/,
    );

    for (const spy of [info, error, warn, log]) {
      for (const c of spy.mock.calls) {
        expect(JSON.stringify(c)).not.toContain(secret);
        expect(JSON.stringify(c)).not.toContain(TOKEN);
      }
    }
  });

  it('logs counts only, never the token', async () => {
    const { sb } = fakeSb({ due: due('70100112', 'chicken thighs') });
    await refreshBasket(sb, TOKEN, { search: vi.fn(async () => [product('Chicken Thighs')]) });
    expect(info).toHaveBeenCalledWith('basket check', { looked: 1, wrote: 1, missed: 0, failed: 0, stopped: 'done' });
    for (const spy of [info, error, warn, log]) for (const c of spy.mock.calls) expect(JSON.stringify(c)).not.toContain(TOKEN);
  });
});

describe('keeps', () => {
  const milk = basketEntry('milk')!;
  const butter = basketEntry('butter')!;
  const beans = basketEntry('black beans')!;

  it('never keeps the lookalikes (Task 2)', () => {
    expect(keeps(milk, candidate('Kroger Milk Chocolate Chips'))).toBe(false);
    expect(keeps(milk, candidate('Silk Unsweetened Almond Milk'))).toBe(false);
    expect(keeps(butter, candidate('Ritz Butter Crackers'))).toBe(false);
  });

  it('never keeps grape tomatoes or jelly for grapes, or crumbs, flour or garlic bread for bread (M2)', () => {
    const grapes = basketEntry('grapes')!;
    const bread = basketEntry('bread')!;
    for (const name of ['Grape Tomatoes', 'Welch’s Concord Grape Jelly', 'Grape Juice', 'Grape Nuts Cereal']) {
      expect(keeps(grapes, candidate(name))).toBe(false);
    }
    for (const name of ['Garlic Bread', 'Plain Bread Crumbs', 'Bread Flour', 'Banana Bread', 'Bread & Butter Pickles', 'Stuffing Mix Bread']) {
      expect(keeps(bread, candidate(name))).toBe(false);
    }
    expect(keeps(grapes, candidate('Red Seedless Grapes'))).toBe(true);
    expect(keeps(bread, candidate('Kroger White Sandwich Bread'))).toBe(true);
  });

  it('keeps the real thing', () => {
    expect(keeps(milk, candidate('Kroger Vitamin D Whole Milk'))).toBe(true);
    expect(keeps(butter, candidate('Kroger Salted Butter Sticks'))).toBe(true);
    expect(keeps(beans, candidate('Kroger Black Beans'))).toBe(true);
  });

  it('judges relevance by the food (or its match), not the search term', () => {
    expect(keeps(beans, candidate('Simple Truth Organic Black Beans'))).toBe(true);
    expect(keeps(beans, candidate('Kroger Pinto Beans'))).toBe(false);
    expect(keeps(basketEntry('white beans')!, candidate('Kroger Cannellini Beans'))).toBe(true);
  });

  it('drops an out-of-stock product', () => {
    expect(keeps(milk, candidate('Kroger Whole Milk', { inStock: false }))).toBe(false);
  });

  it('catches an avoid word in either number', () => {
    expect(keeps(basketEntry('ginger')!, candidate('Ginger Snaps Cookie'))).toBe(false);
    expect(keeps(basketEntry('eggs')!, candidate('Egg Roll'))).toBe(false);
  });
});

describe('keeps: sale-word cleanups', () => {
  const jalapenos = basketEntry('jalapenos')!;
  const halfAndHalf = basketEntry('half and half')!;

  it.each([
    ['Fresh Jalapeno Peppers', true],
    ['Fresh Jalapeño Peppers', true],
    ['JALAPEÑOS', true],
    ['Sliced Pickled Jalapeños', true],
    ['Serrano Peppers', false],
  ])('jalapeño, with or without the accent: %s -> %s', (name, kept) => {
    expect(keeps(jalapenos, candidate(name))).toBe(kept);
  });

  it.each([
    ['Kroger Half & Half', true],
    ['Land O Lakes Half and Half', true],
    ['Horizon Organic Half & Half', true],
    ['Kroger Fat Free Half & Half Quart', true],
    ['Kroger 2% Milk Half Gallon', false],
    ['Whole Milk Half Gallon', false],
    ['Half & Half Iced Tea Lemonade', false],
    ['Kroger Heavy Whipping Cream', false],
    ['Claussen Half Sour Pickles', false],
    ['Half Moon Cookies', false],
    ['Califia Farms Oat Half & Half', false],
    ['Silk Almond Half & Half', false],
    ['Coffee Mate Half & Half Creamer', false],
  ])('half and half, however the label writes it: %s -> %s', (name, kept) => {
    expect(keeps(halfAndHalf, candidate(name))).toBe(kept);
  });

  it('still leaves the other foods alone', () => {
    expect(keeps(basketEntry('milk')!, candidate('Kroger Whole Milk'))).toBe(true);
    expect(keeps(basketEntry('black beans')!, candidate('Kroger Black Beans'))).toBe(true);
  });
});
