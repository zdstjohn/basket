import { describe, expect, it } from 'vitest';
import type { ItemState } from '@/lib/db/queries/list';
import { listTotals, type ListItem } from '@/lib/domain/list';
import type { PriceRow } from '@/lib/list/prices';
import { safewayCounted, safewayNote } from '@/lib/list/prices';
import { buildList, estimatesToAsk, type ListInputs } from '@/lib/useWeekList';

const flags = (o: Partial<ItemState> = {}): ItemState => ({ have_it: false, checked: false, outside_budget: false, ...o });

const price = (canonical: string, store: PriceRow['store'], source: PriceRow['source'], centsPerBase = 100): PriceRow => ({
  canonical,
  store,
  kind: 'count',
  centsPerBase,
  source,
});

const base = (over: Partial<ListInputs> = {}): ListInputs => ({
  entries: [],
  people: [],
  staples: [{ canonical: 'avocado', amount: 2, unit: '', role: 'produce' }],
  alwaysHave: [],
  itemState: {},
  itemStores: [['avocado', 'safeway']],
  categoryStore: {},
  prices: [],
  ...over,
});

const avocado = (items: ListItem[]) => items.find((i) => i.canonical === 'avocado')!;
const none = () => false;

describe('buildList with Safeway', () => {
  it('with the switch on, an AI guess prices the Safeway row and it counts in the Safeway total', () => {
    const built = buildList(base({ safeway: true, prices: [price('avocado', 'safeway', 'ai', 150)] }));
    const row = avocado(built.items);
    expect(row.store).toBe('safeway');
    expect(row.estimateCents).toBe(300);
    expect(built.priceSource[row.key]).toBe('ai');
    const totals = listTotals(built.items);
    expect(totals.byStore.safeway).toEqual({ cents: 300, count: 1 });
    expect(totals.totalCents).toBe(300);
    expect(totals.missingEstimates).toBe(0);
  });

  it('with a store chosen (product mode), Safeway still counts at the guess', () => {
    const built = buildList(base({ safeway: true, locationId: '70100023', prices: [price('avocado', 'safeway', 'ai', 150)] }));
    expect(avocado(built.items).estimateCents).toBe(300);
  });

  it('with the switch off, the row is under Fred Meyer and priced by its rules', () => {
    const prices = [price('avocado', 'safeway', 'ai', 150), price('avocado', 'fred_meyer', 'ai', 90)];
    const built = buildList(base({ safeway: false, prices }));
    const row = avocado(built.items);
    expect(row.store).toBe('fred_meyer');
    expect(row.estimateCents).toBe(180);
    expect(listTotals(built.items).byStore.safeway.count).toBe(0);
  });

  it('an older cache with no switch reads as off', () => {
    const built = buildList(base({ prices: [price('avocado', 'safeway', 'ai', 150)] }));
    expect(avocado(built.items).store).toBe('fred_meyer');
    expect(avocado(built.items).estimateCents).toBeNull();
  });

  it('with the switch on and no Safeway price yet, the row has none and the collector asks Safeway', () => {
    const raw = base({ safeway: true });
    const built = buildList(raw);
    expect(avocado(built.items).estimateCents).toBeNull();
    expect(listTotals(built.items).missingEstimates).toBe(1);
    const asks = estimatesToAsk(raw, built.items, none);
    expect(asks).toEqual([{ canonical: 'avocado', qty: expect.objectContaining({ kind: 'count' }), store: 'safeway' }]);
  });

  it('the collector asks Safeway even with a Fred Meyer store chosen, and never asks Fred Meyer then', () => {
    const raw = base({
      safeway: true,
      locationId: '70100023',
      staples: [
        { canonical: 'avocado', amount: 2, unit: '', role: 'produce' },
        { canonical: 'milk', amount: 1, unit: '', role: 'dairy' },
      ],
    });
    const asks = estimatesToAsk(raw, buildList(raw).items, none);
    expect(asks.map((a) => [a.canonical, a.store])).toEqual([['avocado', 'safeway']]);
  });

  it('the collector still asks Fred Meyer with no store chosen, skips held keys and saved prices', () => {
    const raw = base({
      safeway: true,
      staples: [
        { canonical: 'avocado', amount: 2, unit: '', role: 'produce' },
        { canonical: 'milk', amount: 1, unit: '', role: 'dairy' },
        { canonical: 'bread', amount: 1, unit: '', role: 'bakery' },
      ],
      prices: [price('bread', 'fred_meyer', 'ai')],
    });
    const { items } = buildList(raw);
    expect(estimatesToAsk(raw, items, none).map((a) => [a.canonical, a.store])).toEqual([
      ['milk', 'fred_meyer'],
      ['avocado', 'safeway'],
    ]);
    expect(estimatesToAsk(raw, items, (k) => k.startsWith('safeway|')).map((a) => a.store)).toEqual(['fred_meyer']);
  });

  it('the collector never asks Safeway with the switch off', () => {
    const raw = base({ locationId: '70100023' });
    expect(estimatesToAsk(raw, buildList(raw).items, none)).toEqual([]);
  });
});

describe('safewayCounted and safewayNote', () => {
  it('counts priced Safeway rows in the total, not have-it ones', () => {
    const raw = base({
      safeway: true,
      staples: [
        { canonical: 'avocado', amount: 2, unit: '', role: 'produce' },
        { canonical: 'lime', amount: 2, unit: '', role: 'produce' },
        { canonical: 'cilantro', amount: 1, unit: '', role: 'produce' },
      ],
      itemStores: [['avocado', 'safeway'], ['lime', 'safeway'], ['cilantro', 'safeway']],
      itemState: { cilantro: flags({ have_it: true }) },
      prices: [price('avocado', 'safeway', 'ai'), price('lime', 'safeway', 'ai'), price('cilantro', 'safeway', 'ai')],
    });
    expect(safewayCounted(buildList(raw).items)).toBe(2);
  });

  it('leaves out rows outside the budget and rows with no price', () => {
    const raw = base({
      safeway: true,
      staples: [
        { canonical: 'avocado', amount: 2, unit: '', role: 'produce' },
        { canonical: 'lime', amount: 2, unit: '', role: 'produce' },
        { canonical: 'cilantro', amount: 1, unit: '', role: 'produce' },
      ],
      itemStores: [['avocado', 'safeway'], ['lime', 'safeway'], ['cilantro', 'safeway']],
      itemState: { lime: flags({ outside_budget: true }) },
      prices: [price('avocado', 'safeway', 'ai'), price('lime', 'safeway', 'ai')],
    });
    expect(safewayCounted(buildList(raw).items)).toBe(1);
  });

  it('is 0 with the switch off', () => {
    const raw = base({ prices: [price('avocado', 'safeway', 'ai')] });
    expect(safewayCounted(buildList(raw).items)).toBe(0);
  });

  it('says how many, in the fixed words', () => {
    expect(safewayNote(0)).toBeNull();
    expect(safewayNote(1)).toBe('Includes 1 Safeway item at Basket’s estimate. Instacart’s prices and fees are its own.');
    expect(safewayNote(3)).toBe('Includes 3 Safeway items at Basket’s estimate. Instacart’s prices and fees are its own.');
  });
});
