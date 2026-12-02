import { describe, expect, it } from 'vitest';
import type { Store } from '@/lib/domain/list';
import { isStore, shownStores, STORE_NAMES, storeFor } from '@/lib/list/prices';

describe('shownStores', () => {
  it('is the three stores with Instacart off', () => {
    expect(shownStores(false)).toEqual(['fred_meyer', 'amazon', 'costco']);
    expect(shownStores(false)).not.toContain('safeway');
  });

  it('adds Safeway last with Instacart on', () => {
    expect(shownStores(true)).toEqual(['fred_meyer', 'amazon', 'costco', 'safeway']);
  });
});

describe('Safeway as a store', () => {
  it('is a store with a name', () => {
    expect(isStore('safeway')).toBe(true);
    expect(STORE_NAMES.safeway).toBe('Safeway');
  });
});

describe('storeFor with Safeway', () => {
  const items = new Map<string, Store>([['milk', 'safeway']]);

  it('an item saved at Safeway counts only with the switch on', () => {
    expect(storeFor('milk', 'dairy', items, {}, { safeway: true })).toBe('safeway');
    expect(storeFor('milk', 'dairy', items, { dairy: 'costco' }, { safeway: false })).toBe('costco');
    expect(storeFor('milk', 'dairy', items, {}, { safeway: false })).toBe('fred_meyer');
  });

  it('a category saved at Safeway counts only with the switch on', () => {
    expect(storeFor('onion', 'produce', new Map(), { produce: 'safeway' }, { safeway: true })).toBe('safeway');
    expect(storeFor('onion', 'produce', new Map(), { produce: 'safeway' }, { safeway: false })).toBe('fred_meyer');
  });

  it('with no options the switch is off', () => {
    expect(storeFor('milk', 'dairy', items, {})).toBe('fred_meyer');
    expect(storeFor('onion', 'produce', new Map(), { produce: 'safeway' })).toBe('fred_meyer');
  });

  it('an item at Safeway with the switch off falls to its category, even one at Safeway, then Fred Meyer', () => {
    expect(storeFor('milk', 'dairy', items, { dairy: 'safeway' }, { safeway: false })).toBe('fred_meyer');
  });
});
