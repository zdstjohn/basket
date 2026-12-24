import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) }));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));

const real = vi.hoisted(() => ({ create: null as null | ((...a: never[]) => Promise<string>) }));
vi.mock('@/lib/instacart/link', async (orig) => {
  const m = await orig<typeof import('@/lib/instacart/link')>();
  real.create = m.createShoppingListLink as never;
  return { ...m, createShoppingListLink: vi.fn(m.createShoppingListLink) };
});

import { POST } from '@/app/api/instacart/list/route';
import { createShoppingListLink, InstacartError } from '@/lib/instacart/link';

const spy = vi.mocked(createShoppingListLink);

const URL_ = 'http://localhost/api/instacart/list';
const BACK = 'http://localhost/list?store=safeway';
const FAKE = 'https://customers.dev.instacart.tools/store/shopping_lists/fake';

const row = (canonical: string, extra: Record<string, unknown> = {}) => ({
  canonical,
  text: '2 lb',
  qty: { amount: 907, kind: 'mass', base: 'g' },
  ...extra,
});

function post(items: unknown, headers: Record<string, string> = { origin: 'http://localhost' }): Request {
  const body = new FormData();
  body.set('items', typeof items === 'string' ? items : JSON.stringify(items));
  return new Request(URL_, { method: 'POST', body, headers });
}

let hh = 0;
beforeEach(() => {
  vi.restoreAllMocks();
  spy.mockReset();
  spy.mockImplementation(real.create as never);
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('INSTACART_API_KEY', '');
  vi.stubEnv('INSTACART_ENV', '');
  vi.stubEnv('INSTACART_FAKE', '1');
  getUser.mockResolvedValue({ data: { user: { id: 'u' } } });
  // A fresh household per test, so the 5 s throttle of one test never reaches the next.
  getMyHousehold.mockResolvedValue({ id: `h${++hh}`, name: 'The Smiths' });
});

describe('POST /api/instacart/list', () => {
  it('comes back to next week’s list when that is the list being sent', async () => {
    const withWeek = (week: string, items: unknown) => {
      const body = new FormData();
      body.set('items', JSON.stringify(items));
      body.set('week', week);
      return new Request(URL_, { method: 'POST', body, headers: { origin: 'http://localhost' } });
    };
    await POST(withWeek('2026-12-27', [row('a')]));
    expect(spy.mock.calls[0][1]).toEqual({ title: 'Basket shopping list', linkbackUrl: `${BACK}&week=2026-12-27` });
    const empty = await POST(withWeek('2026-12-27', []));
    expect(empty.headers.get('location')).toBe(`${BACK}&week=2026-12-27&ic=empty`);
    // Anything that is not a date never reaches the address.
    const bad = await POST(withWeek('https://example.com', []));
    expect(bad.headers.get('location')).toBe(`${BACK}&ic=empty`);
  });

  it('sends 3 rows and redirects to the Instacart link', async () => {
    const res = await POST(post([row('a'), row('b'), row('c')]));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${FAKE}?items=3`);
  });

  it('sends only canonical, text and qty, with a title and link back that carry nothing personal', async () => {
    const qty = { amount: 2, kind: 'count', base: 'each', countUnit: 'can', secret: 'x' };
    await POST(
      post([
        row('beans', { qty, sources: ['Tacos'], usingUp: ['rice'], key: 'beans', allergies: ['peanut'], note: 'Anna' }),
      ]),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const [items, opts] = spy.mock.calls[0];
    expect(opts).toEqual({ title: 'Basket shopping list', linkbackUrl: BACK });
    expect(items).toEqual([{ canonical: 'beans', text: '2 lb', qty: { amount: 2, kind: 'count', base: 'each', countUnit: 'can' } }]);
  });

  it('sends at most 100 of 600 rows', async () => {
    const res = await POST(post(Array.from({ length: 600 }, (_, i) => row(`food ${i}`))));
    expect(spy.mock.calls[0][0]).toHaveLength(100);
    expect(res.headers.get('location')).toBe(`${FAKE}?items=100`);
  });

  it('drops a 101-character name, and with no rows left says empty', async () => {
    const res = await POST(post([row('x'.repeat(101))]));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${BACK}&ic=empty`);
  });

  it('drops a bad row and keeps the good ones', async () => {
    await POST(post([row('x'.repeat(101)), row('ok'), { canonical: 'neg', text: '', qty: { amount: -1, kind: 'count', base: 'each' } }, 7]));
    expect(spy.mock.calls[0][0].map((i) => i.canonical)).toEqual(['ok']);
  });

  it('reads malformed JSON as empty', async () => {
    const res = await POST(post('{not json'));
    expect(res.headers.get('location')).toBe(`${BACK}&ic=empty`);
  });

  it('a missing items field is empty', async () => {
    const res = await POST(new Request(URL_, { method: 'POST', body: new FormData(), headers: { origin: 'http://localhost' } }));
    expect(res.headers.get('location')).toBe(`${BACK}&ic=empty`);
  });

  it('a second post within 5 s is slow', async () => {
    await POST(post([row('a')]));
    const res = await POST(post([row('a')]));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${BACK}&ic=slow`);
  });

  it('is 404 when Instacart is not set up', async () => {
    vi.stubEnv('INSTACART_FAKE', '');
    const res = await POST(post([row('a')]));
    expect(res.status).toBe(404);
    expect(getUser).not.toHaveBeenCalled();
  });

  it('refuses a foreign Origin', async () => {
    const res = await POST(post([row('a')], { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
  });

  it('refuses no Origin with sec-fetch-site cross-site, and allows no Origin with same-origin', async () => {
    expect((await POST(post([row('a')], { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect((await POST(post([row('a')], {}))).status).toBe(403);
    expect((await POST(post([row('a')], { 'sec-fetch-site': 'same-origin' }))).status).toBe(303);
  });

  it('sends a signed-out person to sign in', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(post([row('a')]));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('http://localhost/login?next=/list');
  });

  it('turns an InstacartError into its reason', async () => {
    spy.mockRejectedValue(new InstacartError('busy'));
    const res = await POST(post([row('a')]));
    expect(res.headers.get('location')).toBe(`${BACK}&ic=busy`);
  });

  it('never follows a link off Instacart', async () => {
    spy.mockResolvedValue('https://evil.example/');
    const res = await POST(post([row('a')]));
    expect(res.headers.get('location')).toBe(`${BACK}&ic=unavailable`);
  });

  it('turns any other failure into unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    spy.mockRejectedValue(new Error('boom'));
    const res = await POST(post([row('a')]));
    expect(res.headers.get('location')).toBe(`${BACK}&ic=unavailable`);
  });
});
