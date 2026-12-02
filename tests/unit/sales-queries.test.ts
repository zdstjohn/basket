import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { listStoreSales, parseStoreRows } from '@/lib/db/queries/sales';

const good = {
  food: 'chicken thighs',
  upc: '0001111097975',
  name: 'Fred Meyer Boneless Skinless Chicken Thighs',
  size_text: '1 lb',
  size: null,
  sold_by: 'WEIGHT',
  regular_cents: 299,
  promo_cents: 199,
  seen_on: '2026-11-25',
  history: [299, 299, 299, 299],
};

const stub = (answer: { data: unknown; error: { code: string; message: string } | null }) => {
  const calls: unknown[][] = [];
  const sb = {
    rpc(...args: unknown[]) {
      calls.push(args);
      return Promise.resolve(answer);
    },
  } as unknown as SupabaseClient<Database>;
  return { sb, calls };
};

describe('parseStoreRows', () => {
  it('reads a good row', () => {
    expect(parseStoreRows([good])).toEqual([
      {
        food: 'chicken thighs',
        upc: '0001111097975',
        name: 'Fred Meyer Boneless Skinless Chicken Thighs',
        sizeText: '1 lb',
        size: null,
        soldBy: 'WEIGHT',
        regularCents: 299,
        promoCents: 199,
        seenOn: '2026-11-25',
        history: [299, 299, 299, 299],
      },
    ]);
  });
  it('drops a bad UPC, a regular price of 0 and an unknown sold_by', () => {
    const rows = [
      { ...good, upc: '12345' },
      { ...good, upc: '000111109797x' },
      { ...good, regular_cents: 0 },
      { ...good, sold_by: 'BOX' },
      { ...good, food: 'peppers' },
    ];
    expect(parseStoreRows(rows).map((r) => r.food)).toEqual(['peppers']);
  });
  it('drops rows that are not objects, and reads anything but an array as none', () => {
    expect(parseStoreRows([null, 3, 'x', good]).length).toBe(1);
    expect(parseStoreRows(null)).toEqual([]);
    expect(parseStoreRows({ rows: [good] })).toEqual([]);
  });
  it('keeps a good size, and reads a bad one as null', () => {
    const oz = { amount: 453.59, kind: 'mass', base: 'g' };
    const each = { amount: 1, kind: 'count', base: 'each', countUnit: 'ct' };
    expect(parseStoreRows([{ ...good, size: oz }])[0].size).toEqual(oz);
    expect(parseStoreRows([{ ...good, size: each }])[0].size).toEqual(each);
    for (const bad of [
      { amount: 0, kind: 'mass', base: 'g' },
      { amount: -1, kind: 'mass', base: 'g' },
      { amount: 'x', kind: 'mass', base: 'g' },
      { amount: 12, kind: 'weight', base: 'g' },
      { amount: 12, kind: 'mass', base: 'ml' },
      { amount: 12, kind: 'count', base: 'each', countUnit: 3 },
      '16 oz',
      [16],
    ]) {
      expect(parseStoreRows([{ ...good, size: bad }])[0].size).toBeNull();
    }
  });
  it('reads history null as no weeks, and keeps only whole positive cents', () => {
    expect(parseStoreRows([{ ...good, history: null }])[0].history).toEqual([]);
    expect(parseStoreRows([{ ...good, history: [299, null, 0, 1.5, 'x', 289] }])[0].history).toEqual([299, 289]);
  });
  it('reads a promo that is not whole positive cents as none', () => {
    expect(parseStoreRows([{ ...good, promo_cents: null }])[0].promoCents).toBeNull();
    expect(parseStoreRows([{ ...good, promo_cents: 0 }])[0].promoCents).toBeNull();
    expect(parseStoreRows([{ ...good, promo_cents: '199' }])[0].promoCents).toBeNull();
  });
});

describe('listStoreSales', () => {
  it('calls store_sales with the household and reads its rows', async () => {
    const { sb, calls } = stub({ data: [good], error: null });
    const rows = await listStoreSales(sb, 'h-1');
    expect(calls).toEqual([['store_sales', { h: 'h-1' }]]);
    expect(rows.map((r) => r.food)).toEqual(['chicken thighs']);
  });
  it('reads no rows (no store yet, or no prices) as none', async () => {
    const { sb } = stub({ data: null, error: null });
    expect(await listStoreSales(sb, 'h-1')).toEqual([]);
  });
  it('throws the error code only, never the message', async () => {
    const { sb } = stub({ data: null, error: { code: 'P0001', message: 'not_member and private details' } });
    await expect(listStoreSales(sb, 'h-1')).rejects.toThrow(/^P0001$/);
  });
});
