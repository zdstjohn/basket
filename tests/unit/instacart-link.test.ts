import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Quantity } from '@/lib/domain/types';
import { toLineItems, type SendItem } from '@/lib/instacart/line-items';
import { createShoppingListLink, InstacartError, isInstacartLink } from '@/lib/instacart/link';

const KEY = 'sk-test-secret-123';
const GOOD = 'https://customers.dev.instacart.tools/store/shopping_lists/abc';
const OPTS = { title: 'Basket shopping list', linkbackUrl: 'http://localhost/list?store=safeway' };
const g = (amount: number): Quantity => ({ amount, kind: 'mass', base: 'g' });
const items: SendItem[] = [
  { canonical: 'chicken thighs', text: '2 lb', qty: g(907.18474) },
  { canonical: 'eggs', text: '12', qty: { amount: 12, kind: 'count', base: 'each' } },
  { canonical: 'milk', text: '1 gal', qty: { amount: 3785.411784, kind: 'volume', base: 'ml' } },
];

let fetchMock: ReturnType<typeof vi.fn>;
let errSpy: ReturnType<typeof vi.spyOn>;
const reply = (status: number, body: unknown = {}) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  vi.stubEnv('INSTACART_FAKE', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('INSTACART_API_KEY', KEY);
  vi.stubEnv('INSTACART_ENV', 'development');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  // Nothing logged may carry the key, the header or a link.
  for (const call of errSpy.mock.calls) for (const arg of call) {
    const s = String(arg);
    expect(s).not.toContain(KEY);
    expect(s).not.toContain('Bearer');
    expect(s).not.toMatch(/instacart\.(tools|com)|evil/);
  }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const reason = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(InstacartError);
  return (e as InstacartError).reason;
};

describe('createShoppingListLink', () => {
  it('sends exactly the documented request and nothing extra', async () => {
    reply(200, { products_link_url: GOOD });
    await expect(createShoppingListLink(items, OPTS)).resolves.toBe(GOOD);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { body: string }];
    expect(url).toBe('https://connect.dev.instacart.tools/idp/v1/products/products_link');
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}`, Accept: 'application/json', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ title: 'Basket shopping list', link_type: 'shopping_list', expires_in: 7,
      line_items: toLineItems(items), landing_page_configuration: { partner_linkback_url: 'http://localhost/list?store=safeway' } });
  });

  it('production uses the production host and accepts www.instacart.com', async () => {
    vi.stubEnv('INSTACART_ENV', 'production');
    reply(200, { products_link_url: 'https://www.instacart.com/store/shopping_lists/1' });
    await expect(createShoppingListLink(items, OPTS)).resolves.toBe('https://www.instacart.com/store/shopping_lists/1');
    expect(fetchMock.mock.calls[0][0]).toBe('https://connect.instacart.com/idp/v1/products/products_link');
  });

  it('production refuses an instacart.tools link', async () => {
    vi.stubEnv('INSTACART_ENV', 'production');
    reply(200, { products_link_url: GOOD });
    expect(await reason(createShoppingListLink(items, OPTS))).toBe('unavailable');
  });

  it.each([
    [401, 'not_authorized'], [403, 'not_authorized'], [400, 'refused'], [429, 'busy'], [500, 'unavailable'], [503, 'unavailable'],
  ] as const)('status %i → %s, logging the status only', async (status, want) => {
    reply(status, { error: 'x' });
    expect(await reason(createShoppingListLink(items, OPTS))).toBe(want);
    expect(errSpy).toHaveBeenCalledWith('instacart link failed', status);
  });

  it.each([
    [{}], [{ products_link_url: 'http://www.instacart.com/x' }], [{ products_link_url: 'https://evil.example/x' }],
    [{ products_link_url: 'https://instacart.com.evil.example/x' }], [{ products_link_url: 'not a url' }], [{ products_link_url: 7 }],
  ])('200 with a bad link %j → unavailable', async (body) => {
    reply(200, body);
    expect(await reason(createShoppingListLink(items, OPTS))).toBe('unavailable');
  });

  it('a body that is not JSON → unavailable', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    expect(await reason(createShoppingListLink(items, OPTS))).toBe('unavailable');
  });

  it('a network failure → unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await reason(createShoppingListLink(items, OPTS))).toBe('unavailable');
  });

  it('gives up after 10 s → unavailable', async () => {
    // AbortSignal.timeout runs on a native timer, so stand in for it and fire the abort by hand.
    const ctl = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(ctl.signal);
    fetchMock.mockImplementationOnce((_u: string, init: RequestInit) => new Promise((_, rej) => {
      init.signal?.addEventListener('abort', () => rej(init.signal?.reason));
    }));
    const p = reason(createShoppingListLink(items, OPTS));
    expect(timeout).toHaveBeenCalledWith(10_000);
    ctl.abort(new DOMException('timed out', 'TimeoutError'));
    expect(await p).toBe('unavailable');
  });

  it('fake mode answers a fake link without calling fetch', async () => {
    vi.stubEnv('INSTACART_API_KEY', '');
    vi.stubEnv('INSTACART_ENV', '');
    vi.stubEnv('INSTACART_FAKE', '1');
    await expect(createShoppingListLink(items, OPTS)).resolves.toBe('https://customers.dev.instacart.tools/store/shopping_lists/fake?items=3');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('not configured → unavailable, without calling fetch', async () => {
    vi.stubEnv('INSTACART_API_KEY', '');
    expect(await reason(createShoppingListLink(items, OPTS))).toBe('unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('isInstacartLink', () => {
  it('needs https and an Instacart host; instacart.tools only off production', () => {
    expect(isInstacartLink('https://www.instacart.com/store/x', 'production')).toBe(true);
    expect(isInstacartLink('https://instacart.com/x', 'production')).toBe(true);
    expect(isInstacartLink('http://www.instacart.com/x', 'production')).toBe(false);
    expect(isInstacartLink('https://evil.example/x', 'development')).toBe(false);
    expect(isInstacartLink('https://instacart.com.evil.example/x', 'development')).toBe(false);
    expect(isInstacartLink('https://notinstacart.com/x', 'production')).toBe(false);
    expect(isInstacartLink('https://www.instacart.com@evil.example/x', 'production')).toBe(false);
    expect(isInstacartLink('nope', 'production')).toBe(false);
    for (const env of ['development', 'fake'] as const) expect(isInstacartLink(GOOD, env)).toBe(true);
    expect(isInstacartLink(GOOD, 'production')).toBe(false);
    expect(isInstacartLink('https://instacart.tools/x', 'development')).toBe(true);
  });
});
