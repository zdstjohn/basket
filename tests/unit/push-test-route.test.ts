import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
const requireHousehold = vi.fn();
const pushReady = vi.fn();
const sendPush = vi.fn();
const mySubscriptions = vi.fn();
const deleteSubscription = vi.fn();
vi.mock('@/lib/api/household-context', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/household-context')>()),
  requireHousehold: () => requireHousehold(),
}));
vi.mock('@/lib/push/send', () => ({ pushReady: () => pushReady(), sendPush: (...a: unknown[]) => sendPush(...a) }));
vi.mock('@/lib/db/queries/reminders', () => ({
  mySubscriptions: (...a: unknown[]) => mySubscriptions(...a),
  deleteSubscription: (...a: unknown[]) => deleteSubscription(...a),
}));

import { POST } from '@/app/api/push/test/route';

const rpc = vi.fn();
const rows = [
  { endpoint: 'https://fcm.googleapis.com/fcm/send/one', p256dh: 'p1', auth: 'a1' },
  { endpoint: 'https://web.push.apple.com/two', p256dh: 'p2', auth: 'a2' },
];
const call = () => POST(new Request('https://basket.example.test/api/push/test', { method: 'POST' }));

beforeEach(() => {
  for (const f of [requireHousehold, pushReady, sendPush, mySubscriptions, deleteSubscription, rpc]) f.mockReset();
  requireHousehold.mockResolvedValue({ sb: { rpc }, household: { id: 'h' } });
  pushReady.mockReturnValue(true);
  rpc.mockResolvedValue({ data: true, error: null });
  mySubscriptions.mockResolvedValue(rows);
  sendPush.mockResolvedValue('ok');
});

describe('POST /api/push/test', () => {
  it('is 401 when signed out', async () => {
    requireHousehold.mockResolvedValue(NextResponse.json({ error: 'unauthorized' }, { status: 401 }));
    const res = await call();
    expect(res.status).toBe(401);
  });
  it('is 503 not_configured before the daily count is touched', async () => {
    pushReady.mockReturnValue(false);
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'not_configured' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('is 429 too_many when the day is used up', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const res = await call();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'too_many' });
    expect(sendPush).not.toHaveBeenCalled();
  });
  it('is 409 no_device with no rows', async () => {
    mySubscriptions.mockResolvedValue([]);
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_device' });
  });
  it('sends to each row, deletes the gone one, and says how many went', async () => {
    sendPush.mockImplementation(async (s: { endpoint: string }) => (s.endpoint.includes('two') ? 'gone' : 'ok'));
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1 });
    expect(deleteSubscription).toHaveBeenCalledTimes(1);
    expect(deleteSubscription.mock.calls[0][1]).toBe(rows[1].endpoint);
  });
  it('sends the reminders-are-on message, declaratively, with a short life', async () => {
    await call();
    const [sub, payload, opts] = sendPush.mock.calls[0];
    expect(sub).toEqual(rows[0]);
    const p = JSON.parse(payload as string);
    expect(p.web_push).toBe(8030);
    expect(p.notification.title).toBe('Reminders are on');
    expect(p.notification.tag).toBe('test');
    expect(p.notification.navigate).toBe('https://basket.example.test/week');
    expect(opts).toEqual({ ttlSeconds: 300, urgency: 'normal' });
  });
  it('never logs an endpoint or the payload', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    sendPush.mockRejectedValueOnce(new Error(`boom ${rows[0].endpoint}`));
    await call();
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    expect(logged).not.toContain('fcm.googleapis');
    expect(logged).not.toContain('web_push');
    expect(logged).not.toContain('Reminders are on');
    spies.forEach((s) => s.mockRestore());
  });
});
