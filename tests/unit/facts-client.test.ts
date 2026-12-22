import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealRow } from '@/lib/db/rows';
import { fillFacts, isFetching, mealsNeedingFacts, postFacts, SlowDown } from '@/lib/list/facts-client';

const meal = (id: string, over: Partial<MealRow> = {}) =>
  ({ id, source_url: 'https://www.example.com/r', facts_checked_at: null, steps: null, ...over }) as MealRow;

const linked = meal('linked');
const checked = meal('checked', { facts_checked_at: '2026-11-01T00:00:00Z' });
const noLink = meal('nolink', { source_url: null });
const hasSteps = meal('steps', { steps: ['Boil.'] as MealRow['steps'] });

describe('facts client', () => {
  it('picks only meals with a link and no facts yet', () => {
    expect(mealsNeedingFacts([linked, checked, noLink, hasSteps])).toEqual([linked.id]);
  });

  it('asks for three at most, once each', async () => {
    const post = vi.fn().mockResolvedValue({ found: true });
    expect(await fillFacts(['a', 'b', 'c', 'd'], post)).toBe(3);
    await fillFacts(['a', 'b', 'c', 'd'], post);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('stops at the first network error', async () => {
    const post = vi.fn().mockRejectedValueOnce(new TypeError('offline'));
    expect(await fillFacts(['x', 'y'], post)).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('says which meals are in flight', async () => {
    let release!: (v: { found: boolean }) => void;
    const post = vi.fn(() => new Promise<{ found: boolean }>((r) => (release = r)));
    const done = fillFacts(['q'], post);
    expect(isFetching('q')).toBe(true);
    release({ found: false });
    await done;
    expect(isFetching('q')).toBe(false);
  });

  it('runs one meal at a time, even across two calls', async () => {
    const releases: ((v: { found: boolean }) => void)[] = [];
    const post = vi.fn(() => new Promise<{ found: boolean }>((r) => releases.push(r)));
    const first = fillFacts(['r1'], post);
    const second = fillFacts(['r2'], post);
    await Promise.resolve();
    expect(post).toHaveBeenCalledTimes(1);
    releases[0]({ found: true });
    await first;
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    releases[1]({ found: false });
    expect(await second).toBe(0);
  });

  it('posts the meal id and reads found; a refused request counts as not found', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ found: true }), { status: 200 }));
    expect(await postFacts('m1')).toEqual({ found: true });
    expect(fetchSpy).toHaveBeenCalledWith('/api/meals/facts', expect.objectContaining({ method: 'POST', body: JSON.stringify({ mealId: 'm1' }) }));
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }));
    expect(await postFacts('m2')).toEqual({ found: false });
    fetchSpy.mockRestore();
  });

  it('leaves the meals it never reached free for a later call', async () => {
    const post = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({ found: true });
    expect(await fillFacts(['n1', 'n2', 'n3'], post)).toBe(0);
    expect(await fillFacts(['n1', 'n2', 'n3'], post)).toBe(2);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['n1', 'n2', 'n3']);
  });

  it('never picks the same meal in two calls, even while the first is waiting', async () => {
    const releases: ((v: { found: boolean }) => void)[] = [];
    const post = vi.fn<(id: string) => Promise<{ found: boolean }>>(() => new Promise((r) => releases.push(r)));
    const first = fillFacts(['s1', 's2'], post);
    const second = fillFacts(['s1', 's2', 's3'], post);
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(releases.length).toBe(i + 1));
      releases[i]({ found: false });
    }
    await Promise.all([first, second]);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['s1', 's2', 's3']);
  });

  it('stops on a 429 as it does offline', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'slow_down' }), { status: 429 }));
    await expect(postFacts('t1')).rejects.toThrow();
    expect(await fillFacts(['t1', 't2'])).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    fetchSpy.mockRestore();
  });
});

describe('facts client after a 429', () => {
  // A day past the real clock: later than any wait an earlier test in this file left behind (the client's
  // "slowed until" is module-level), whatever today's date is.
  const t0 = Math.floor(Date.now() / 1000) * 1000 + 86_400_000; // whole seconds, as an HTTP date has
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(t0);
  });
  afterEach(() => vi.useRealTimers());

  const refused = (headers: Record<string, string>) => new Response(JSON.stringify({ error: 'slow_down' }), { status: 429, headers });
  const waitOf = async (headers: Record<string, string>) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(refused(headers));
    const err = await postFacts('w').catch((e: unknown) => e);
    fetchSpy.mockRestore();
    expect(err).toBeInstanceOf(SlowDown);
    return (err as SlowDown).ms;
  };

  it('reads how long to wait from retry-after: seconds or a date, a minute when missing or odd, an hour at most', async () => {
    expect(await waitOf({ 'retry-after': '600' })).toBe(600_000);
    expect(await waitOf({ 'retry-after': new Date(t0 + 90_000).toUTCString() })).toBe(90_000);
    expect(await waitOf({})).toBe(60_000);
    expect(await waitOf({ 'retry-after': 'soon' })).toBe(60_000);
    expect(await waitOf({ 'retry-after': '-5' })).toBe(60_000);
    expect(await waitOf({ 'retry-after': '86400' })).toBe(3_600_000);
  });

  it('asks nothing at all until then, and then asks again, the refused meal first', async () => {
    const post = vi.fn().mockRejectedValueOnce(new SlowDown(600_000)).mockResolvedValue({ found: true });
    expect(await fillFacts(['u1', 'u2'], post)).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);

    vi.setSystemTime(t0 + 599_000);
    expect(await fillFacts(['u1', 'u2', 'u3'], post)).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);

    vi.setSystemTime(t0 + 601_000);
    expect(await fillFacts(['u1', 'u2'], post)).toBe(2);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['u1', 'u1', 'u2']);
  });

  it('a fill waiting behind the refused one asks nothing either', async () => {
    vi.setSystemTime(t0 + 10_000_000);
    let refuse!: (e: unknown) => void;
    const post = vi.fn<(id: string) => Promise<{ found: boolean }>>()
      .mockImplementationOnce(() => new Promise((_, r) => (refuse = r)))
      .mockResolvedValue({ found: true });
    const first = fillFacts(['v1'], post);
    const second = fillFacts(['v2'], post);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    refuse(new SlowDown(60_000));
    expect(await first).toBe(0);
    expect(await second).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

// Audit, Dec 21: three recipe pages that never load were first in line on every visit, so the rest rarely got a turn.
describe('facts client: a page that failed for now waits its turn', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10 * 86_400_000); // past any wait an earlier test left behind
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** A new visit: the module's memory of what it asked is gone, the phone's storage is not. */
  const newVisit = async () => {
    vi.resetModules();
    return (await import('@/lib/list/facts-client')).fillFacts;
  };

  it('the next visit skips the pages that failed for now and reaches the rest', async () => {
    const later = vi.fn().mockResolvedValue({ found: false, later: true });
    await (await newVisit())(['bad1', 'bad2', 'bad3', 'good'], later);
    expect(later.mock.calls.map((c) => c[0])).toEqual(['bad1', 'bad2', 'bad3']);
    const post = vi.fn().mockResolvedValue({ found: true });
    expect(await (await newVisit())(['bad1', 'bad2', 'bad3', 'good'], post)).toBe(1);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['good']);
  });

  it('asks again after three days', async () => {
    await (await newVisit())(['bad'], vi.fn().mockResolvedValue({ found: false, later: true }));
    vi.setSystemTime(Date.now() + 3 * 86_400_000 + 1);
    const post = vi.fn().mockResolvedValue({ found: true });
    expect(await (await newVisit())(['bad'], post)).toBe(1);
  });

  it('works with storage off or damaged', async () => {
    store.set('bk-facts-later', '{not json');
    const post = vi.fn().mockResolvedValue({ found: false, later: true });
    await (await newVisit())(['m1'], post);
    vi.stubGlobal('localStorage', undefined);
    await (await newVisit())(['m2'], post);
    expect(post).toHaveBeenCalledTimes(2);
  });
});
