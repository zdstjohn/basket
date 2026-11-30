import { describe, expect, it, vi } from 'vitest';
import type { MealRow } from '@/lib/db/rows';
import { fillFacts, isFetching, mealsNeedingFacts, postFacts } from '@/lib/list/facts-client';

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
});
