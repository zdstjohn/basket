import { describe, expect, it } from 'vitest';
import { adWeekStart, bestForFood, median, MIN_WEEKS, moneyOf, orderSales, saleOf, type Sale, type StoreRow } from '@/lib/domain/sales';
import type { Quantity } from '@/lib/domain/types';

const row = (o: Partial<StoreRow>): StoreRow => ({
  food: 'chicken thighs', upc: '0020000000101', name: 'Chicken thighs', sizeText: '1 lb',
  size: null, soldBy: 'WEIGHT', regularCents: 299, promoCents: 199, seenOn: '2026-12-02', history: [299, 299, 279, 299], ...o,
});
const FULL = [1000, 1000, 1000, 1000];

describe('saleOf', () => {
  it('needs four earlier weeks before it trusts the history', () => expect(MIN_WEEKS).toBe(4));

  it.each<[string, StoreRow, Partial<Sale> | null]>([
    ['a real sale against four weeks', row({}), { usualCents: 299, saleCents: 199, offCents: 100, thin: false, weeks: 4 }],
    ['the same promo every week is not a sale', row({ history: [199, 199, 199, 199] }), null],
    ['on sale most weeks: the usual price is the sale price', row({ history: [199, 199, 299, 199] }), null],
    ['exactly 10% under counts', row({ regularCents: 1000, promoCents: 900, history: FULL }), { usualCents: 1000, offCents: 100 }],
    ['one cent short of 10% does not', row({ regularCents: 1000, promoCents: 901, history: FULL }), null],
    ['no promo', row({ promoCents: null }), null],
    ['promo equal to regular', row({ promoCents: 299 }), null],
    ['promo above regular', row({ promoCents: 349 }), null],
    ['a zero promo is not a price', row({ promoCents: 0 }), null],
    ['three earlier weeks at the same tag: not a sale', row({ history: [199, 199, 199] }), null],
    ['three earlier weeks: compared with their middle', row({ history: [299, 279, 299] }), { usualCents: 299, thin: true, weeks: 3, offCents: 100 }],
    ['no history at all: the tag’s regular price', row({ history: [] }), { usualCents: 299, thin: true, weeks: 0, offCents: 100 }],
    ['thin and under 10% off regular', row({ promoCents: 279, history: [] }), null],
    ['thin, exactly 10% off regular counts', row({ regularCents: 1000, promoCents: 900, history: [] }), { usualCents: 1000, offCents: 100, thin: true }],
    ['thin, one cent short of 10% does not', row({ regularCents: 1000, promoCents: 901, history: [1000] }), null],
    ['one week of history at the same tag: not a sale', row({ history: [199] }), null],
    ['one week of history at 229: a sale against 229, not the tag’s 299', row({ history: [229] }), { usualCents: 229, saleCents: 199, thin: true, weeks: 1, offCents: 30 }],
    ['one week of history at 221: 199 is just short of 10% under it', row({ history: [221] }), null],
    ['one week of history above today’s regular: the saving is the tag’s', row({ history: [349] }), { usualCents: 349, thin: true, weeks: 1, offCents: 100 }],
    ['regular went up, sale is the old price', row({ regularCents: 399, promoCents: 299, history: [299, 299, 299, 299] }), null],
    ['regular fell below the median: the saving is the tag’s', row({ regularCents: 349, promoCents: 299, history: [399, 399, 399, 399] }), { usualCents: 399, offCents: 50 }],
  ])('%s', (_n, r, want) => {
    const got = saleOf(r);
    if (want === null) expect(got).toBeNull();
    else expect(got).toMatchObject({ ...want, kindMiss: false, food: r.food, row: r });
  });

  it('works for the average real promo, about 18% off, on a thin week', () => {
    expect(saleOf(row({ regularCents: 500, promoCents: 410, history: [] }))).toMatchObject({ saleCents: 410, usualCents: 500, offCents: 90, thin: true });
  });

  it('does not change the history it is given', () => {
    const history = [399, 199, 299, 249];
    saleOf(row({ history }));
    expect(history).toEqual([399, 199, 299, 249]);
  });
});

describe('median', () => {
  it('finds the middle', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(median([5])).toBe(5);
    expect(median([])).toBe(0);
    expect(median([199, 299])).toBe(249);
  });
  it('does not sort the caller’s list', () => {
    const v = [3, 1, 2];
    median(v);
    expect(v).toEqual([3, 1, 2]);
  });
});

describe('adWeekStart', () => {
  it('knows the ad week', () => {
    expect(adWeekStart('2026-11-26')).toBe('2026-11-25');
    expect(adWeekStart('2026-11-25')).toBe('2026-11-25');
    expect(adWeekStart('2026-11-24')).toBe('2026-11-18');
    expect(adWeekStart('2026-11-29')).toBe('2026-11-25');
    expect(adWeekStart('2026-12-01')).toBe('2026-11-25');
    expect(adWeekStart('2026-12-02')).toBe('2026-12-02');
    expect(adWeekStart('2027-01-01')).toBe('2026-12-30');
  });
});

const ORGANIC_THIGHS = 'Simple Truth Organic Chicken Thighs';

describe('bestForFood', () => {
  const never = (): boolean => false;

  it('picks the larger share off, even with fewer cents off', () => {
    const a = row({ food: 'eggs', upc: 'a', name: 'Large eggs 18 ct', regularCents: 1000, promoCents: 800, history: FULL });
    const b = row({ food: 'eggs', upc: 'b', name: 'Large eggs 12 ct', regularCents: 300, promoCents: 200, history: [300, 300, 300, 300] });
    const [got, ...rest] = bestForFood([a, b], never);
    expect(rest).toEqual([]);
    expect(got.row.upc).toBe('b');
    expect(got.offCents).toBeLessThan(200);
    expect(got.kindMiss).toBe(false);
  });

  it('trusts a full history over a bigger thin saving', () => {
    const thin = row({ upc: 'thin', regularCents: 500, promoCents: 400, history: [] });
    const full = row({ upc: 'full', regularCents: 500, promoCents: 440, history: [500, 500, 500, 500] });
    expect(bestForFood([thin, full], never).map((s) => s.row.upc)).toEqual(['full']);
  });

  it('a sale checked against earlier weeks beats a first-week tag, even a bigger one (M3)', () => {
    const first = row({ upc: 'first', regularCents: 400, promoCents: 300, history: [] });
    const checked = row({ upc: 'checked', regularCents: 400, promoCents: 340, history: [400, 400, 400] });
    expect(bestForFood([first, checked], never).map((s) => s.row.upc)).toEqual(['checked']);
    expect(bestForFood([checked, first], never).map((s) => s.row.upc)).toEqual(['checked']);
  });

  it('breaks a tie by the lower price, then the name', () => {
    const big = row({ upc: 'big', name: 'B thighs', regularCents: 1000, promoCents: 800, history: FULL });
    const small = row({ upc: 'small', name: 'C thighs', regularCents: 500, promoCents: 400, history: [500, 500, 500, 500] });
    expect(bestForFood([big, small], never)[0].row.upc).toBe('small');
    const same = row({ upc: 'same', name: 'A thighs', regularCents: 500, promoCents: 400, history: [500, 500, 500, 500] });
    expect(bestForFood([small, same], never)[0].row.upc).toBe('same');
  });

  describe('the kind the household buys (P7)', () => {
    const plain = row({ upc: 'plain', name: 'Chicken Thighs', regularCents: 299, promoCents: null });
    const organic = row({ upc: 'org', name: ORGANIC_THIGHS, regularCents: 799, promoCents: 599, history: [799, 799, 799, 799] });

    it('names the organic sale for a plain household, but marks it the other kind', () => {
      expect(bestForFood([plain, organic], () => false)).toEqual([expect.objectContaining({ kindMiss: true, row: organic })]);
    });
    it('the same sale is the right kind for an organic-first household', () => {
      expect(bestForFood([plain, organic], () => true)).toEqual([expect.objectContaining({ kindMiss: false, row: organic })]);
    });
    it('organic-first with only a plain sale: the plain one, marked the other kind', () => {
      const plainSale = row({ upc: 'plain', name: 'Chicken Thighs' });
      const organicFull = row({ upc: 'org', name: ORGANIC_THIGHS, regularCents: 799, promoCents: null });
      expect(bestForFood([plainSale, organicFull], () => true)).toEqual([expect.objectContaining({ kindMiss: true, row: plainSale })]);
    });
    it('the preferred kind wins even when the other kind saves more', () => {
      const plainSmall = row({ upc: 'plain', name: 'Chicken Thighs', regularCents: 1000, promoCents: 900, history: FULL });
      const organicBig = row({ upc: 'org', name: ORGANIC_THIGHS, regularCents: 1000, promoCents: 500, history: FULL });
      expect(bestForFood([organicBig, plainSmall], () => false)).toEqual([expect.objectContaining({ kindMiss: false, row: plainSmall })]);
      expect(bestForFood([organicBig, plainSmall], () => true)).toEqual([expect.objectContaining({ kindMiss: false, row: organicBig })]);
    });
    it('asks about each food by its name', () => {
      const asked: string[] = [];
      bestForFood([plain, organic, row({ food: 'eggs', upc: 'e' })], (f) => (asked.push(f), false));
      expect(asked).toEqual(expect.arrayContaining(['chicken thighs', 'eggs']));
    });
  });

  it('leaves out a food with no real sale', () => {
    const tag = row({ food: 'milk', upc: 'm', history: [199, 199, 199, 199] });
    const none = row({ food: 'bread', upc: 'b', promoCents: null });
    const eggs = row({ food: 'eggs', upc: 'e' });
    expect(bestForFood([tag, none, eggs], never).map((s) => s.food)).toEqual(['eggs']);
  });

  it('keeps the order foods were first seen', () => {
    const rows = [
      row({ food: 'onions', upc: '1' }),
      row({ food: 'eggs', upc: '2' }),
      row({ food: 'onions', upc: '3', promoCents: 149 }),
      row({ food: 'apples', upc: '4' }),
    ];
    const got = bestForFood(rows, never);
    expect(got.map((s) => s.food)).toEqual(['onions', 'eggs', 'apples']);
    expect(got[0].row.upc).toBe('3');
  });

  it('gives nothing for nothing', () => expect(bestForFood([], never)).toEqual([]));

  // I2: the dollars use the cheapest product per unit of the food, within the household's kind.
  describe('what the dollars use', () => {
    const dozen: Quantity = { amount: 12, kind: 'count', base: 'each' };
    const eggs = (o: Partial<StoreRow>): StoreRow =>
      row({ food: 'eggs', soldBy: 'UNIT', size: dozen, history: [899, 899, 899, 899], ...o });
    const brand = eggs({ upc: 'brand', name: 'Vital Farms Large Eggs', regularCents: 899, promoCents: 699 });

    it('a sale is its own product when nothing of its kind costs less per unit', () => {
      const dear = eggs({ upc: 'other', name: 'Pete and Gerry’s Eggs', regularCents: 999, promoCents: null, history: [999, 999, 999, 999] });
      const [got] = bestForFood([brand, dear], never);
      expect(got.row.upc).toBe('brand');
      expect(moneyOf(got)).toEqual({ row: brand, offCents: 200 });
    });

    it('a dearer name-brand sale gives no dollars when a store-brand dozen not on sale costs less', () => {
      const store = eggs({ upc: 'store', name: 'Kroger Grade A Large Eggs', regularCents: 349, promoCents: null, history: [349, 349, 349, 349] });
      const [got] = bestForFood([brand, store], never);
      expect(got.row.upc).toBe('brand');
      expect(got.kindMiss).toBe(false);
      expect(moneyOf(got)).toBeNull();
    });

    it('per unit: an 18-count at $4.99 is cheaper than a dozen at $3.49', () => {
      const big = eggs({ upc: 'big', name: 'Kroger Large Eggs 18 ct', size: { amount: 18, kind: 'count', base: 'each' }, regularCents: 499, promoCents: null });
      const store = eggs({ upc: 'store', name: 'Kroger Grade A Large Eggs', regularCents: 349, promoCents: 299, history: [349, 349, 349, 349] });
      // 299/12 ≈ 24.9¢ an egg, 499/18 ≈ 27.7¢: the sale dozen is still the cheapest.
      expect(moneyOf(bestForFood([store, big], never)[0])).toEqual({ row: store, offCents: 50 });
    });

    it('when the cheaper product is itself a real sale with the same evidence, it is the one named and counted', () => {
      const store = eggs({ upc: 'store', name: 'Kroger Grade A Large Eggs', regularCents: 349, promoCents: 299, history: [349, 349, 349, 349] });
      for (const rows of [[brand, store], [store, brand]]) {
        const [got] = bestForFood(rows, never);
        expect(got.row.upc).toBe('store'); // cheapest per unit, though the brand's share off is larger
        expect(moneyOf(got)).toEqual({ row: store, offCents: 50 });
      }
    });

    it('evidence first: a cheaper first-week tag does not outrank a checked sale, and stops its dollars', () => {
      const firstWeek = eggs({ upc: 'new', name: 'Kroger Grade A Large Eggs', regularCents: 449, promoCents: 299, history: [] });
      const [got] = bestForFood([firstWeek, brand], never);
      expect(got.row.upc).toBe('brand');
      expect(moneyOf(got)).toBeNull();
    });

    it('a cheaper product whose size cannot be compared does not change the pick', () => {
      const unsized = eggs({ upc: 'unsized', name: 'Kroger Eggs', size: null, regularCents: 399, promoCents: 349, history: [399, 399, 399, 399] });
      const [got] = bestForFood([brand, unsized], never);
      expect(got.row.upc).toBe('brand');
      expect(moneyOf(got)).toEqual({ row: brand, offCents: 200 });
    });

    it('a cheaper tag that is not a real sale (there every week) is still what the family would buy', () => {
      const store = eggs({ upc: 'store', name: 'Kroger Grade A Large Eggs', regularCents: 399, promoCents: 299, history: [299, 299, 299, 299] });
      expect(moneyOf(bestForFood([brand, store], never)[0])).toBeNull();
    });

    it('by the pound: a cheaper plain pack not on sale stops the dollars', () => {
      const sale = row({ upc: 'sale', name: 'Foster Farms Chicken Thighs', regularCents: 399, promoCents: 299, history: [399, 399, 399, 399] });
      const plain = row({ upc: 'plain', name: 'Kroger Chicken Thighs', regularCents: 249, promoCents: null, history: [249, 249, 249, 249] });
      expect(moneyOf(bestForFood([sale, plain], never)[0])).toBeNull();
    });

    it('only the household’s kind counts (P7): a cheaper organic row does not stop a plain household’s dollars', () => {
      const plainSale = eggs({ upc: 'plain', name: 'Kroger Large Eggs', regularCents: 449, promoCents: 349, history: [449, 449, 449, 449] });
      const organicCheap = eggs({ upc: 'org', name: 'Simple Truth Organic Eggs', regularCents: 299, promoCents: null, history: [299, 299, 299, 299] });
      expect(moneyOf(bestForFood([plainSale, organicCheap], () => false)[0])).toEqual({ row: plainSale, offCents: 100 });
    });

    it('only the household’s kind counts (P7): for an organic household a cheaper plain row does not stop the dollars', () => {
      const organicSale = eggs({ upc: 'org', name: 'Simple Truth Organic Eggs', regularCents: 599, promoCents: 449, history: [599, 599, 599, 599] });
      const plainCheap = eggs({ upc: 'plain', name: 'Kroger Large Eggs', regularCents: 299, promoCents: null, history: [299, 299, 299, 299] });
      expect(moneyOf(bestForFood([organicSale, plainCheap], () => true)[0])).toEqual({ row: organicSale, offCents: 150 });
    });

    it('sizes that cannot be compared are left out', () => {
      const unsized = eggs({ upc: 'unsized', name: 'Kroger Eggs', size: null, regularCents: 199, promoCents: null });
      const litre = eggs({ upc: 'carton', name: 'Kroger Egg Whites', size: { amount: 473, kind: 'volume', base: 'ml' }, regularCents: 199, promoCents: null });
      expect(moneyOf(bestForFood([brand, unsized, litre], never)[0])).toEqual({ row: brand, offCents: 200 });
    });
  });
});

describe('orderSales', () => {
  const sale = (food: string, offCents: number): Sale => ({
    food, row: row({ food }), saleCents: 100, usualCents: 300, offCents, thin: false, weeks: 4, kindMiss: false,
  });
  const groups: Record<string, number> = { eggs: 0, milk: 0, beef: 1, onions: 2, apples: 2 };
  const groupIndex = (f: string): number => groups[f];

  it('orders by group, then cents off, then name', () => {
    const got = orderSales([sale('apples', 50), sale('onions', 50), sale('beef', 10), sale('milk', 20), sale('eggs', 90)], groupIndex);
    expect(got.map((s) => s.food)).toEqual(['eggs', 'milk', 'beef', 'apples', 'onions']);
  });

  it('puts the foods marked last at the end, in the same order', () => {
    const got = orderSales([sale('apples', 50), sale('onions', 50), sale('beef', 10), sale('milk', 20), sale('eggs', 90)], groupIndex, (f) => f === 'eggs' || f === 'beef');
    expect(got.map((s) => s.food)).toEqual(['milk', 'apples', 'onions', 'eggs', 'beef']);
  });

  it('does not change the list it is given', () => {
    const list = [sale('onions', 50), sale('eggs', 90)];
    orderSales(list, groupIndex);
    expect(list.map((s) => s.food)).toEqual(['onions', 'eggs']);
  });
});
