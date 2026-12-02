import { describe, expect, it } from 'vitest';
import { krogerStore } from '@/lib/kroger/banner';
import { fmNotices } from '@/lib/list/fm-notices';
import { storeLabel } from '@/lib/list/prices';
import { meterNote } from '@/lib/domain/plan-words';
import { storeLine } from '@/lib/sales/words';

describe('storeLabel', () => {
  it('names the household’s Kroger store in the Kroger slot', () => {
    expect(storeLabel('fred_meyer', krogerStore('QFC - X', ['FRED']))).toBe('QFC');
    expect(storeLabel('fred_meyer', krogerStore('Fred Meyer - X', ['FRED']))).toBe('Fred Meyer');
    expect(storeLabel('fred_meyer', krogerStore(null, ['FRED']))).toBe('Fred Meyer');
  });
  it('keeps the other stores’ own names', () => {
    const qfc = krogerStore('QFC - X', ['FRED']);
    expect(storeLabel('amazon', qfc)).toBe('Amazon');
    expect(storeLabel('costco', qfc)).toBe('Costco');
  });
});

describe('the store named in copy', () => {
  it('sales header', () => {
    expect(storeLine('QFC - Tacoma Proctor', '2026-12-02', '2026-12-04', ['FRED'])).toMatch(/^QFC · Tacoma Proctor · /);
  });
  it('plan words', () => {
    const o = { drafted: 4, exact: true, pricing: false, unpriced: 0, storeName: 'QFC' };
    expect(meterNote(o)).toEqual(['With these 4 dinners. QFC prices today, whole packages.']);
  });
  it('connect notices', () => {
    const n = fmNotices('QFC');
    expect(n.connected).toBe('QFC is connected.');
    expect(n.denied).toBe('QFC wasn’t connected.');
    expect(Object.keys(n)).toEqual(['connected', 'denied', 'failed', 'disconnectFailed']);
  });
});
