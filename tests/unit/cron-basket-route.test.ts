import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshBasket = vi.fn();
const rpc = vi.fn();
const createAnonClient = vi.fn(() => ({ rpc }));

vi.mock('@/lib/sales/refresh', () => ({ refreshBasket: (...a: unknown[]) => refreshBasket(...a) }));
vi.mock('@/lib/db/anon', () => ({ createAnonClient: () => createAnonClient() }));

import { maxDuration, POST } from '@/app/api/cron/basket/route';

const TOKEN = '0123456789abcdef'.repeat(4);
const RESULT = { looked: 3, wrote: 2, missed: 1, failed: 0, stopped: 'done' };

const req = (headers: Record<string, string>, body?: string) =>
  new Request('http://x.test/api/cron/basket', { method: 'POST', headers, body });
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json' });

let spies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  refreshBasket.mockReset().mockResolvedValue(RESULT);
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  createAnonClient.mockClear();
  spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  // Nothing the route logged ever carries the token.
  for (const s of spies) for (const c of s.mock.calls) expect(JSON.stringify(c)).not.toContain(TOKEN);
  vi.restoreAllMocks();
});

const expectNoDb = () => {
  expect(createAnonClient).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(refreshBasket).not.toHaveBeenCalled();
};

describe('POST /api/cron/basket', () => {
  it('may run for a minute', () => {
    expect(maxDuration).toBe(60);
  });

  it.each([
    ['no header', {}],
    ['Bearer and 63 hex characters', { authorization: `Bearer ${TOKEN.slice(1)}` }],
    ['Bearer and 65 hex characters', { authorization: `Bearer ${TOKEN}0` }],
    ['uppercase hex', { authorization: `Bearer ${TOKEN.toUpperCase()}` }],
    ['the token without "Bearer "', { authorization: TOKEN }],
    ['lower-case "bearer"', { authorization: `bearer ${TOKEN}` }],
    ['two spaces', { authorization: `Bearer  ${TOKEN}` }],
    ['text after the token', { authorization: `Bearer ${TOKEN} x` }],
  ])('refuses %s with a plain 401 and no database call', async (_name, headers) => {
    const res = await POST(req(headers as Record<string, string>, '{}'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expectNoDb();
  });

  it('refuses a token cron_ok does not accept with a 401, doing nothing', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(rpc).toHaveBeenCalledWith('cron_ok', { token: TOKEN, job: 'basket' });
    expect(refreshBasket).not.toHaveBeenCalled();
  });

  it('answers 500 when cron_ok errors, without its message', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling statement SECRETDETAIL' } });
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
    expect(refreshBasket).not.toHaveBeenCalled();
    for (const s of spies) for (const c of s.mock.calls) expect(JSON.stringify(c)).not.toContain('SECRETDETAIL');
  });

  it('claims the token, runs the check once with it, and answers with the counts', async () => {
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESULT);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('cron_ok', { token: TOKEN, job: 'basket' });
    expect(refreshBasket).toHaveBeenCalledTimes(1);
    expect(refreshBasket.mock.calls[0][1]).toBe(TOKEN);
    expect(refreshBasket.mock.calls[0][2]).toEqual({ only: undefined });
  });

  it('takes an empty body', async () => {
    const res = await POST(req({ authorization: `Bearer ${TOKEN}` }));
    expect(res.status).toBe(200);
    expect(refreshBasket).toHaveBeenCalledTimes(1);
  });

  it('passes only through', async () => {
    const res = await POST(req(bearer(), JSON.stringify({ only: '70100112' })));
    expect(res.status).toBe(200);
    expect(refreshBasket.mock.calls[0][2]).toEqual({ only: '70100112' });
  });

  it.each([
    ['only with a path', JSON.stringify({ only: '../x' })],
    ['only too long', JSON.stringify({ only: '1'.repeat(21) })],
    ['only empty', JSON.stringify({ only: '' })],
    ['only a number', JSON.stringify({ only: 70100112 })],
    ['another key', JSON.stringify({ only: '70100112', all: true })],
    ['an array', '[]'],
    ['null', 'null'],
    ['not JSON', '{only'],
  ])('refuses %s with 400 before any database call', async (_name, body) => {
    const res = await POST(req(bearer(), body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_request' });
    expectNoDb();
  });

  it('answers 500 when the check throws, logging only the error text', async () => {
    refreshBasket.mockRejectedValue(new Error('write P0001'));
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
    expect(spies[3]).toHaveBeenCalledWith('basket check failed', 'write P0001');
  });

  it('never puts the token in any answer', async () => {
    const bodies: string[] = [];
    for (const setup of [
      () => rpc.mockResolvedValue({ data: true, error: null }),
      () => rpc.mockResolvedValue({ data: false, error: null }),
      () => rpc.mockResolvedValue({ data: null, error: { code: 'x', message: TOKEN } }),
      () => refreshBasket.mockRejectedValue(new Error('due 42501')),
    ]) {
      setup();
      const res = await POST(req(bearer(), '{}'));
      bodies.push(await res.text(), JSON.stringify([...res.headers]));
    }
    for (const b of bodies) expect(b).not.toContain(TOKEN);
  });
});
