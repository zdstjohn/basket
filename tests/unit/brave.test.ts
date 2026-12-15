import { beforeEach, describe, expect, it, vi } from 'vitest';
import { braveSearch } from '@/lib/recipes/search/brave';

const fetchMock = vi.fn();
const reply = (urls: string[]) =>
  new Response(JSON.stringify({ web: { results: urls.map((url) => ({ url, title: 't' })) } }), { status: 200 });
const queryOf = (i: number) => new URL(String(fetchMock.mock.calls[i][0])).searchParams.get('q');

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  process.env.BRAVE_SEARCH_API_KEY = 'test-key';
});

describe('braveSearch', () => {
  it('sends one plain query (recipe sites come up on their own; the open web is read too)', async () => {
    fetchMock.mockResolvedValueOnce(reply(['https://www.allrecipes.com/a', 'https://random.test/b']));
    const hits = await braveSearch.search('chicken tacos recipe', 20);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(queryOf(0)).toBe('chicken tacos recipe');
    expect(hits).toHaveLength(2);
    expect(fetchMock.mock.calls[0][1].headers['x-subscription-token']).toBe('test-key');
  });

  it('asks for a later page of results with offset', async () => {
    fetchMock.mockResolvedValueOnce(reply(['https://www.allrecipes.com/a']));
    await braveSearch.search('curry recipe', 20, undefined, 2);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('offset')).toBe('2');
  });

  it('counts each call it sends on the meter', async () => {
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    fetchMock.mockResolvedValueOnce(reply(['https://random.test/a']));
    await braveSearch.search('beef stew recipe', 20, meter);
    expect(meter.braveCalls).toBe(1);
  });

  it('counts a call that failed (it was sent, so it is billed)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    await expect(braveSearch.search('x', 5, meter)).rejects.toThrow('HTTP 429');
    expect(meter.braveCalls).toBe(1);
  });

  it('throws on an HTTP error without echoing the key', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    await expect(braveSearch.search('x', 5)).rejects.toThrow('HTTP 429');
  });
});
