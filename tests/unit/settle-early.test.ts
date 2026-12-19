import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settleEarly } from '@/lib/recipes/search/early';

const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const failLater = (ms: number) => new Promise<never>((_, j) => setTimeout(() => j(new Error('x')), ms));
const good = (v: string) => v.startsWith('card');

describe('settleEarly (recipe search stops waiting for slow pages; Dec 18 speed pass)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns as soon as enough cards are in, leaving the slow pages as pending', async () => {
    const p = settleEarly([later(100, 'card a'), later(200, 'card b'), later(5000, 'card c')], good, { enough: 2, softMs: 2500, have: 0 });
    await vi.advanceTimersByTimeAsync(200);
    const r = await p;
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled', 'pending']);
  });

  it('returns at the soft limit when at least one card is in', async () => {
    let done = false;
    const p = settleEarly([later(100, 'card a'), later(5000, 'card b')], good, { enough: 12, softMs: 2500, have: 0 }).then((r) => {
      done = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(2499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).map((x) => x.status)).toEqual(['fulfilled', 'pending']);
  });

  it('counts cards found earlier toward the soft limit', async () => {
    const p = settleEarly([later(5000, 'card b')], good, { enough: 12, softMs: 2500, have: 3 });
    await vi.advanceTimersByTimeAsync(2500);
    expect((await p)[0].status).toBe('pending');
  });

  it('keeps waiting past the soft limit while no card is in, then takes the first card', async () => {
    const p = settleEarly([later(100, 'no card'), failLater(200), later(4000, 'card late'), later(5800, 'card later')], good, {
      enough: 12,
      softMs: 2500,
      have: 0,
    });
    await vi.advanceTimersByTimeAsync(4000);
    const r = await p;
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'pending']);
  });

  it('waits for everything when nothing gives a card', async () => {
    const p = settleEarly([later(100, 'no card'), failLater(5900)], good, { enough: 12, softMs: 2500, have: 0 });
    await vi.advanceTimersByTimeAsync(5900);
    expect((await p).map((x) => x.status)).toEqual(['fulfilled', 'rejected']);
  });

  it('is empty at once for no pages, and never waits when enough is already met', async () => {
    expect(await settleEarly([], good, { enough: 12, softMs: 2500, have: 0 })).toEqual([]);
    const r = await settleEarly([later(5000, 'card')], good, { enough: 0, softMs: 2500, have: 12 });
    expect(r[0].status).toBe('pending');
  });
});
