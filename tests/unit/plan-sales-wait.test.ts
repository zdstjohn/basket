import { describe, expect, it } from 'vitest';
import { SALES_WAIT_MS, salesSettled } from '@/lib/plan/sales-wait';

describe('salesSettled (P19)', () => {
  const start = 1_000_000;
  it('waits while the sales read is loading, at most two seconds', () => {
    expect(SALES_WAIT_MS).toBe(2000);
    expect(salesSettled('loading', start, start)).toBe(false);
    expect(salesSettled('loading', start, start + 1999)).toBe(false);
    expect(salesSettled('loading', start, start + 2000)).toBe(true);
    expect(salesSettled('loading', start, start + 60_000)).toBe(true);
  });
  it('is settled at once for any answer: ready, nothing, none yet, error or no store', () => {
    for (const s of ['ready', 'nothing', 'none_yet', 'error', 'no_store'] as const) expect(salesSettled(s, start, start)).toBe(true);
  });
});
