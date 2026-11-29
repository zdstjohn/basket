import { beforeEach, describe, expect, it, vi } from 'vitest';
import beans from '../fixtures/kroger/products-black-beans.json';
import chicken from '../fixtures/kroger/products-chicken-thighs.json';
import eggs from '../fixtures/kroger/products-eggs.json';
import { krogerSb } from '../helpers/kroger-sb';

vi.mock('@/lib/kroger/products', async (orig) => {
  const m = await orig<typeof import('@/lib/kroger/products')>();
  return { ...m, searchProducts: vi.fn() };
});

import { getMatches } from '@/lib/kroger/matches';
import { searchProducts, type KrogerProduct } from '@/lib/kroger/products';
import type { Candidate } from '@/lib/domain/packages';

const search = vi.mocked(searchProducts);
const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const LOC = '70100390';
const cand = (upc: string, over: Partial<Candidate> = {}): Candidate => ({
  upc, name: 'Thing', brand: null, sizeText: '1 lb', size: null, soldBy: 'WEIGHT', regularCents: 399,
  promoCents: null, imageUrl: null, relevant: true, inStock: true, ...over,
});
const run = (sb: unknown, names: string[], organicFor?: Set<string>) =>
  getMatches(names, { sb: sb as never, householdId: 'h1', locationId: LOC, organicFor });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('KROGER_FAKE', '1');
  search.mockResolvedValue(chicken.data as KrogerProduct[]);
});

describe('getMatches', () => {
  it('uses a fresh cached row with no search and no spend', async () => {
    const { sb, calls } = krogerSb({ matches: [{ canonical: 'rice', term: 'rice', candidates: [cand('0001111000001')], fetched_at: ago(1) }] });
    const r = await run(sb, ['rice']);
    expect(search).not.toHaveBeenCalled();
    expect(calls.spend).toEqual([]);
    expect(r).toMatchObject({ limited: false, failed: 0 });
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0]).toMatchObject({ canonical: 'rice', locationId: LOC, term: 'rice' });
    expect(r.matches[0].candidates[0].upc).toBe('0001111000001');
  });

  it('searches again after 24 hours and replaces the row', async () => {
    const { sb, calls } = krogerSb({ matches: [{ canonical: 'chicken thighs', term: 'chicken thighs', candidates: [], fetched_at: ago(25) }] });
    const r = await run(sb, ['chicken thighs']);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('chicken thighs', LOC);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1]);
    expect(r.matches[0].candidates).toHaveLength(2);
    expect(Date.now() - Date.parse(r.matches[0].fetchedAt)).toBeLessThan(10_000);
    expect(calls.upserts.kroger_matches[0].rows[0]).toMatchObject({ household_id: 'h1', location_id: LOC, canonical: 'chicken thighs', term: 'chicken thighs' });
    expect(calls.upserts.kroger_matches[0].opts).toMatchObject({ onConflict: 'household_id,location_id,canonical' });
  });

  it('searches with the chosen search term when it differs from the cached one', async () => {
    const { sb } = krogerSb({
      matches: [{ canonical: 'chicken', term: 'chicken', candidates: [cand('0001111000001')], fetched_at: ago(1) }],
      choices: [{ canonical: 'chicken', search_term: 'chicken thighs' }],
    });
    const r = await run(sb, ['chicken']);
    expect(search).toHaveBeenCalledWith('chicken thighs', LOC);
    expect(r.matches[0].term).toBe('chicken thighs');
  });

  it('is limited, searches nothing and returns the stale row when the daily 400 is used', async () => {
    const stale = [cand('0001111000001')];
    const { sb } = krogerSb({ used: 401, matches: [{ canonical: 'rice', term: 'rice', candidates: stale, fetched_at: ago(30) }] });
    const r = await run(sb, ['rice', 'beans']);
    expect(r.limited).toBe(true);
    expect(search).not.toHaveBeenCalled();
    expect(r.matches.map((m) => m.canonical)).toEqual(['rice']);
    expect(r.matches[0].candidates[0].upc).toBe('0001111000001');
  });

  it('treats a refused spend as limited even when the unchanged total is under 400', async () => {
    const { sb, calls } = krogerSb({ used: 395 });
    const names = Array.from({ length: 10 }, (_, i) => `food ${i}`);
    const r = await run(sb, names);
    expect(r.limited).toBe(true);
    expect(search).not.toHaveBeenCalled();
    expect(calls.spend.filter((n) => n > 0).every((n) => n === 10)).toBe(true);
  });

  it('is limited when all households together are over the ceiling', async () => {
    const { sb } = krogerSb({ limited: true });
    const r = await run(sb, ['rice']);
    expect(r.limited).toBe(true);
    expect(search).not.toHaveBeenCalled();
  });

  it('works in chunks of 60, one spend per chunk', async () => {
    const { sb, calls } = krogerSb({});
    search.mockResolvedValue([]);
    const names = Array.from({ length: 130 }, (_, i) => `food ${i}`);
    const r = await run(sb, names);
    expect(calls.spend.filter((n) => n > 0)).toEqual([60, 60, 10]);
    expect(search).toHaveBeenCalledTimes(130);
    expect(r.matches).toHaveLength(130);
  });

  it('stops after the chunk that crosses the cap', async () => {
    const { sb } = krogerSb({ used: 300 });
    search.mockResolvedValue([]);
    const names = Array.from({ length: 130 }, (_, i) => `food ${i}`);
    const r = await run(sb, names);
    expect(r.limited).toBe(true);
    expect(search).toHaveBeenCalledTimes(60);
  });

  it('keeps the old row and counts a failure when a search throws, logging no token', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = krogerSb({ matches: [{ canonical: 'rice', term: 'rice', candidates: [cand('0001111000001')], fetched_at: ago(30) }] });
    search.mockRejectedValueOnce(new Error('kroger /products 429'));
    const r = await run(sb, ['rice']);
    expect(r.failed).toBe(1);
    expect(r.limited).toBe(false);
    expect(r.matches[0].candidates[0].upc).toBe('0001111000001');
    expect(log).toHaveBeenCalledTimes(1);
    const text = log.mock.calls[0].map(String).join(' ');
    expect(text).toContain('kroger match failed');
    expect(text).not.toMatch(/bearer|token|secret/i);
    log.mockRestore();
  });

  it('returns the matches with failed set when the search worked but saving it failed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = krogerSb({ upsertError: 'db down' });
    const r = await run(sb, ['chicken thighs']);
    expect(search).toHaveBeenCalledTimes(1);
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0].candidates).toHaveLength(2);
    expect(r.failed).toBe(1);
    log.mockRestore();
  });

  it('saves an empty result as no candidates and does not ask again', async () => {
    const { sb, calls } = krogerSb({});
    search.mockResolvedValue([]);
    const first = await run(sb, ['unobtainium']);
    expect(first.matches[0].candidates).toEqual([]);
    expect(calls.upserts.kroger_matches[0].rows[0].candidates).toEqual([]);
    const second = await run(sb, ['unobtainium']);
    expect(search).toHaveBeenCalledTimes(1);
    expect(second.matches[0].candidates).toEqual([]);
  });

  it('logs one price observation per candidate, ignoring duplicates', async () => {
    const { sb, calls } = krogerSb({});
    await run(sb, ['chicken thighs']);
    const o = calls.upserts.price_observations[0];
    expect(o.opts).toMatchObject({ onConflict: 'household_id,location_id,upc,seen_on', ignoreDuplicates: true });
    expect(o.rows).toEqual([
      { household_id: 'h1', location_id: LOC, upc: '0020000000001', regular_cents: 399, promo_cents: null },
      { household_id: 'h1', location_id: LOC, upc: '0020000000002', regular_cents: 599, promo_cents: null },
    ]);
  });

  it('throws KrogerNotConfigured, spending nothing, when there are no credentials', async () => {
    vi.stubEnv('KROGER_FAKE', '');
    vi.stubEnv('KROGER_CLIENT_ID', '');
    vi.stubEnv('KROGER_CLIENT_SECRET', '');
    const { sb, calls } = krogerSb({});
    await expect(run(sb, ['rice'])).rejects.toMatchObject({ name: 'KrogerNotConfigured' });
    expect(calls.spend).toEqual([]);
  });
});

describe('getMatches organic-first', () => {
  const product = (upc: string, description: string, stockLevel = 'HIGH'): KrogerProduct => ({
    upc, brand: undefined, description,
    items: [{ size: '5 oz', soldBy: 'UNIT', price: { regular: 2.49 }, inventory: { stockLevel } }],
  });

  it('searches "organic <food>" first and, with an organic hit, searches once', async () => {
    search.mockResolvedValue(beans.data as KrogerProduct[]);
    const { sb, calls } = krogerSb({});
    const r = await run(sb, ['black beans'], new Set(['black beans']));
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('organic black beans', LOC);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1]);
    expect(r.matches[0].term).toBe('organic black beans');
    // Relevant to the food, not the wording: a plain black bean product found by the organic search still counts.
    const byName = new Map(r.matches[0].candidates.map((c) => [c.name, c.relevant]));
    expect(byName.get('Simple Truth Organic Black Beans')).toBe(true);
    expect(byName.get('Kroger Pinto Beans')).toBe(false);
    expect(calls.upserts.kroger_matches[0].rows[0]).toMatchObject({ canonical: 'black beans', term: 'organic black beans' });
  });

  it('with no relevant organic found, pays one more lookup and searches the plain wording, once a day', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const { sb, calls } = krogerSb({});
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic eggs', 'eggs']);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1, 1]);
    // The row answers the organic-first ask (so it is not asked again today) and holds the plain search's products.
    expect(r.matches[0].term).toBe('organic eggs');
    expect(r.matches[0].candidates.map((c) => c.name)).toContain('Kroger Grade A Large White Eggs');
    expect(r.limited).toBe(false);
    const again = await run(sb, ['eggs'], new Set(['eggs']));
    expect(search).toHaveBeenCalledTimes(2);
    expect(again.matches[0].candidates).toHaveLength(2);
  });

  it('counts an organic product that is out of stock as a miss, so an in-stock product can be found', async () => {
    search
      .mockResolvedValueOnce([product('0003333000001', 'Simple Truth Organic Baby Spinach', 'TEMPORARILY_OUT_OF_STOCK')])
      .mockResolvedValueOnce([product('0003333000002', 'Kroger Baby Spinach')]);
    const { sb, calls } = krogerSb({});
    const r = await run(sb, ['baby spinach'], new Set(['baby spinach']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic baby spinach', 'baby spinach']);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1, 1]);
    expect(r.matches[0].candidates.map((c) => c.name)).toEqual(['Kroger Baby Spinach']);
  });

  it('uses the household\'s own words as they are, with no organic wording', async () => {
    const { sb, calls } = krogerSb({ choices: [{ canonical: 'chicken', search_term: 'chicken thighs' }] });
    const r = await run(sb, ['chicken'], new Set(['chicken']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['chicken thighs']);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1]);
    expect(r.matches[0].term).toBe('chicken thighs');
  });

  it('searches a food that is not organic-first exactly as before', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const { sb, calls } = krogerSb({});
    const r = await run(sb, ['eggs', 'chicken thighs'], new Set(['chicken thighs']));
    expect(search).toHaveBeenCalledWith('eggs', LOC);
    expect(search).not.toHaveBeenCalledWith('organic eggs', LOC);
    expect(r.matches.find((m) => m.canonical === 'eggs')?.term).toBe('eggs');
    expect(calls.spend.filter((n) => n > 0)[0]).toBe(2);
  });

  it('with the switch off again, an "organic …" row is not used for the plain wording', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const { sb } = krogerSb({ matches: [{ canonical: 'eggs', term: 'organic eggs', candidates: [cand('0001111000099')], fetched_at: ago(1) }] });
    const r = await run(sb, ['eggs']);
    expect(search.mock.calls.map((c) => c[0])).toEqual(['eggs']);
    expect(r.matches[0].term).toBe('eggs');
  });

  it('with the switch turned on, a fresh plain row is searched again organic-first', async () => {
    search.mockResolvedValue(beans.data as KrogerProduct[]);
    const { sb } = krogerSb({ matches: [{ canonical: 'black beans', term: 'black beans', candidates: [cand('0001111000001')], fetched_at: ago(1) }] });
    const r = await run(sb, ['black beans'], new Set(['black beans']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic black beans']);
    expect(r.matches[0].term).toBe('organic black beans');
  });

  const ordered = (used: number) => {
    const order: string[] = [];
    search.mockImplementation(async (term: string) => {
      order.push(`search ${term}`);
      return eggs.data as KrogerProduct[];
    });
    const k = krogerSb({ used });
    const rpc = k.sb.rpc;
    k.sb.rpc = async (fn: string, args: { n?: number }) => {
      if (fn === 'kroger_spend' && (args.n ?? 0) > 0) order.push(`spend ${args.n}`);
      return rpc(fn, args);
    };
    return { ...k, order };
  };

  it('charges the second lookup before it runs', async () => {
    const { sb, order } = ordered(398);
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(order).toEqual(['spend 1', 'search organic eggs', 'spend 1', 'search eggs']);
    expect(r.limited).toBe(false);
  });

  it('at the daily cap leaves the second lookup out, marks it limited and keeps the organic search', async () => {
    const { sb, calls, order } = ordered(399);
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(order).toEqual(['spend 1', 'search organic eggs']);
    expect(calls.spend.filter((n) => n > 0)).toEqual([1]);
    expect(r.limited).toBe(true);
    expect(r.matches[0].term).toBe('organic eggs');
    expect(r.matches[0].candidates).toHaveLength(2);
  });

  it('leaves the second lookup out when kroger_spend refuses it (another phone spent first)', async () => {
    const { sb, order } = ordered(0);
    const rpc = sb.rpc;
    let charges = 0;
    sb.rpc = async (fn: string, args: { n?: number }) => {
      // The second charge is refused: kroger_spend hands back an unchanged total.
      if (fn === 'kroger_spend' && (args.n ?? 0) > 0 && ++charges === 2) {
        order.push(`spend ${args.n}`);
        return { data: 1, error: null };
      }
      return rpc(fn, args);
    };
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(order).toEqual(['spend 1', 'search organic eggs', 'spend 1']);
    expect(r.limited).toBe(true);
  });

  it('charges the second lookups for many foods in one spend, after the first round', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const { sb, calls } = krogerSb({});
    const names = ['eggs', 'large eggs', 'white eggs'];
    await run(sb, names, new Set(names));
    expect(calls.spend.filter((n) => n > 0)).toEqual([3, 3]);
    expect(search).toHaveBeenCalledTimes(6);
  });

  it('keeps the organic search when the plain one fails, and counts the failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    search.mockResolvedValueOnce(eggs.data as KrogerProduct[]).mockRejectedValueOnce(new Error('kroger /products 500'));
    const { sb } = krogerSb({});
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(r.failed).toBe(1);
    expect(r.matches[0].term).toBe('organic eggs');
    expect(r.matches[0].candidates).toHaveLength(2);
    log.mockRestore();
  });

  it('marks the row of a miss as a fallback, and the family\'s own words "organic <food>" are still searched over it', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const k = krogerSb({});
    const first = await run(k.sb, ['eggs'], new Set(['eggs']));
    expect(first.matches[0]).toMatchObject({ term: 'organic eggs', organicFallback: true });
    expect(k.calls.upserts.kroger_matches[0].rows[0]).toMatchObject({ term: 'organic eggs', organic_fallback: true });
    search.mockClear();
    // The family now types "organic eggs" themselves: their own words win and are searched as they are.
    const own = krogerSb({ matches: k.matches, choices: [{ canonical: 'eggs', search_term: 'organic eggs' }] });
    const r = await run(own.sb, ['eggs'], new Set(['eggs']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic eggs']);
    expect(r.matches[0]).toMatchObject({ term: 'organic eggs', organicFallback: false });
    // Switch off with those words kept: still their words, no fallback row reused.
    const off = krogerSb({ matches: k.matches, choices: [{ canonical: 'eggs', search_term: 'organic eggs' }] });
    search.mockClear();
    await run(off.sb, ['eggs']);
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic eggs']);
  });

  it('an organic hit is not a fallback, and its row serves the family\'s own "organic <food>" words', async () => {
    search.mockResolvedValue(beans.data as KrogerProduct[]);
    const k = krogerSb({});
    const first = await run(k.sb, ['black beans'], new Set(['black beans']));
    expect(first.matches[0].organicFallback).toBe(false);
    expect(k.calls.upserts.kroger_matches[0].rows[0]).toMatchObject({ organic_fallback: false });
  });

  const expired = (iso: unknown) => Date.now() - Date.parse(String(iso)) >= 24 * HOUR;

  it('saves a miss whose plain lookup was refused at the cap already past its day, so the cart knows it and it is asked again', async () => {
    const { sb, calls, order } = ordered(399);
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(order).toEqual(['spend 1', 'search organic eggs']);
    expect(r.limited).toBe(true);
    expect(r.matches[0].candidates).toHaveLength(2);
    const saved = calls.upserts.kroger_matches[0].rows[0];
    expect(saved).toMatchObject({ term: 'organic eggs', organic_fallback: false });
    expect(expired(saved.fetched_at)).toBe(true);
    expect(expired(r.matches[0].fetchedAt)).toBe(true);
    // Still due: the next ask (here at the cap) searches nothing and spends nothing, and hands the row back.
    order.length = 0;
    const again = await run(sb, ['eggs'], new Set(['eggs']));
    expect(order).toEqual([]);
    expect(again.limited).toBe(true);
    expect(again.matches[0].candidates).toHaveLength(2);
  });

  it('saves a miss whose plain lookup failed already past its day', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    search.mockResolvedValueOnce(eggs.data as KrogerProduct[]).mockRejectedValueOnce(new Error('kroger /products 500'));
    const { sb, calls } = krogerSb({});
    const r = await run(sb, ['eggs'], new Set(['eggs']));
    expect(r.failed).toBe(1);
    expect(r.matches[0].candidates).toHaveLength(2);
    expect(expired(calls.upserts.kroger_matches[0].rows[0].fetched_at)).toBe(true);
    expect(expired(r.matches[0].fetchedAt)).toBe(true);
    log.mockRestore();
  });

  it('saves a fallback row and an organic hit as fresh', async () => {
    search.mockResolvedValue(eggs.data as KrogerProduct[]);
    const { sb, calls } = krogerSb({});
    await run(sb, ['eggs'], new Set(['eggs']));
    expect(expired(calls.upserts.kroger_matches[0].rows[0].fetched_at)).toBe(false);
  });

  it('counts an organic product past the first five relevant ones as a miss (the list only ranks those five)', async () => {
    const conventional = Array.from({ length: 5 }, (_, i) => product(`000333300010${i}`, `Kroger Baby Spinach ${i}`));
    search
      .mockResolvedValueOnce([...conventional, product('0003333000110', 'Simple Truth Organic Baby Spinach')])
      .mockResolvedValueOnce(conventional);
    const { sb } = krogerSb({});
    await run(sb, ['baby spinach'], new Set(['baby spinach']));
    expect(search.mock.calls.map((c) => c[0])).toEqual(['organic baby spinach', 'baby spinach']);
  });
});

