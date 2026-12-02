import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/kroger/token', async (orig) => ({
  ...(await orig<typeof import('@/lib/kroger/token')>()),
  getKrogerToken: async () => 'tok',
}));

import { krogerGet, KrogerHttpError } from '@/lib/kroger/http';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

describe('krogerGet', () => {
  it('rejects a non-200 answer with a KrogerHttpError carrying the status', async () => {
    fetchMock.mockResolvedValueOnce(new Response('slow down', { status: 429 }));
    const err = await krogerGet('/products', { 'filter.term': 'milk' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KrogerHttpError);
    expect(err).toBeInstanceOf(Error);
    expect((err as KrogerHttpError).status).toBe(429);
    expect((err as KrogerHttpError).message).toBe('kroger /products 429');
  });

  it('carries no token, header or URL', async () => {
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 403 }));
    const err = (await krogerGet('/products', { 'filter.term': 'milk' }).catch((e: unknown) => e)) as KrogerHttpError;
    expect(err.status).toBe(403);
    const seen = JSON.stringify({ ...err, message: err.message, stack: err.stack });
    expect(seen).not.toContain('tok');
    expect(seen).not.toContain('Bearer');
    expect(seen).not.toContain('api.kroger.com');
    expect(Object.keys(err).sort()).toEqual(['name', 'status']);
  });
});
