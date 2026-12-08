import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const rpc = vi.fn();
const createAnonClient = vi.fn(() => ({ rpc }));
const pushReady = vi.fn(() => true);
const sendPush = vi.fn();
vi.mock('@/lib/db/anon', () => ({ createAnonClient: () => createAnonClient() }));
vi.mock('@/lib/push/send', () => ({ pushReady: () => pushReady(), sendPush: (...a: unknown[]) => sendPush(...a) }));

import { maxDuration, POST } from '@/app/api/cron/reminders/route';
import * as route from '@/app/api/cron/reminders/route';

const TOKEN = '0123456789abcdef'.repeat(4);
const req = (headers: Record<string, string>, body?: string) =>
  new Request('http://x.test/api/cron/reminders', { method: 'POST', headers, body });
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}` });

const PERSON = {
  user_id: 'P1',
  time_zone: 'America/Los_Angeles',
  dinner_time: '18:00',
  prefs: { evening_on: true, evening_time: '19:30', timed_on: false, quiet_start: '22:00', quiet_end: '07:00' },
  subs: [{ endpoint: 'https://fcm.googleapis.com/x', p256dh: 'p', auth: 'a' }],
  dinners: [
    {
      week_meal_id: 'wm',
      meal_id: 'm',
      date: '2026-11-27',
      name: 'Chili',
      prep: [{ id: 'a', kind: 'soak', text: 'Soak the beans', on: true, when: 'night_before', hours: null }],
      prep_done: [],
    },
  ],
};

let spies: ReturnType<typeof vi.spyOn>[];
const calls = (name: string) => rpc.mock.calls.filter((c) => c[0] === name);

beforeEach(() => {
  vi.unstubAllEnvs();
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fn === 'cron_ok') return { data: true, error: null };
    if (fn === 'reminders_material') return { data: [PERSON], error: null };
    if (fn === 'reminders_claim') return { data: ['evening:2026-11-27:wm:m'], error: null };
    return { data: 1, error: null };
  });
  createAnonClient.mockClear();
  pushReady.mockReset().mockReturnValue(true);
  sendPush.mockReset().mockResolvedValue('ok');
  spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  for (const s of spies) for (const c of s.mock.calls) expect(JSON.stringify(c)).not.toMatch(new RegExp(`${TOKEN}|Chili|fcm\\.googleapis`));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /api/cron/reminders', () => {
  it('may run for a minute and exports only POST', () => {
    expect(maxDuration).toBe(60);
    expect(Object.keys(route).filter((k) => ['GET', 'PUT', 'DELETE', 'PATCH', 'HEAD'].includes(k))).toEqual([]);
  });

  it.each([
    ['no header', {}],
    ['short', { authorization: 'Bearer short' }],
    ['lower-case bearer', { authorization: `bearer ${TOKEN}` }],
    ['upper-case hex', { authorization: `Bearer ${TOKEN.toUpperCase()}` }],
  ])('refuses %s with 401 and no database call', async (_n, headers) => {
    const res = await POST(req(headers as Record<string, string>, '{}'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(createAnonClient).not.toHaveBeenCalled();
  });

  it('401 when cron_ok is false, doing nothing more', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('cron_ok', { token: TOKEN, job: 'reminders' });
  });

  it('500 when cron_ok errors', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'SECRETDETAIL' } });
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
  });

  it('400 on bad JSON', async () => {
    const res = await POST(req(bearer(), '{nope'));
    expect(res.status).toBe(400);
    expect(createAnonClient).not.toHaveBeenCalled();
  });

  it('200 with counts, every reminders rpc carrying the same token', async () => {
    vi.stubEnv('PUSH_FAKE', '1');
    const res = await POST(req(bearer(), JSON.stringify({ at: '2026-11-27T03:30:00Z' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1, gone: 0, failed: 0, claimFailed: 0 });
    for (const fn of ['reminders_material', 'reminders_claim', 'reminders_report']) {
      expect(calls(fn).length).toBe(1);
      expect(calls(fn)[0][1].token).toBe(TOKEN);
    }
    expect(spies[0]).toHaveBeenCalledWith('reminders 1 sent, 0 gone, 0 failed, 0 claims failed');
  });

  it('honours at only with PUSH_FAKE', async () => {
    const body = JSON.stringify({ at: '2026-11-27T03:30:00Z' });
    vi.stubEnv('PUSH_FAKE', '1');
    await POST(req(bearer(), body));
    expect(sendPush).toHaveBeenCalledTimes(1);
    sendPush.mockClear();
    vi.stubEnv('PUSH_FAKE', '');
    const res = await POST(req(bearer(), body));
    expect(res.status).toBe(200);
    expect(sendPush).not.toHaveBeenCalled(); // the real clock is nowhere near 19:30 on 2026-11-26
  });

  it('503 not_configured before material or any claim', async () => {
    pushReady.mockReturnValue(false);
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'not_configured' });
    expect(calls('reminders_material').length).toBe(0);
    expect(calls('reminders_claim').length).toBe(0);
  });

  it('503 when sendPush throws push_not_configured anyway', async () => {
    vi.stubEnv('PUSH_FAKE', '1');
    sendPush.mockRejectedValue(new Error('push_not_configured'));
    const res = await POST(req(bearer(), JSON.stringify({ at: '2026-11-27T03:30:00Z' })));
    expect(res.status).toBe(503);
  });

  it('500 when reminders_material errors', async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === 'cron_ok' ? { data: true, error: null } : { data: null, error: { code: 'XX000', message: 'SECRETDETAIL' } },
    );
    const res = await POST(req(bearer(), '{}'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
    for (const s of spies) for (const c of s.mock.calls) expect(JSON.stringify(c)).not.toContain('SECRETDETAIL');
  });
});
