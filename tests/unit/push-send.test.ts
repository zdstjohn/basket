import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('web-push', () => {
  class WebPushError extends Error {
    statusCode: number;
    constructor(statusCode: number) {
      super('Received unexpected response code');
      this.statusCode = statusCode;
    }
  }
  return { WebPushError, sendNotification: vi.fn() };
});

import { sendNotification, WebPushError } from 'web-push';
import { pushReady, sendPush, sentByFake } from '@/lib/push/send';

const send = vi.mocked(sendNotification);
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/secret-endpoint-token', p256dh: 'p256-dummy', auth: 'auth-dummy' };
const OPTS = { ttlSeconds: 1800, urgency: 'high' as const };
const PAYLOAD = '{"secret":"payload-body"}';

function env(on: boolean) {
  vi.stubEnv('PUSH_FAKE', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', on ? 'dummy-public' : '');
  vi.stubEnv('VAPID_PRIVATE_KEY', on ? 'dummy-private' : '');
  vi.stubEnv('VAPID_SUBJECT', on ? 'mailto:owner@example.test' : '');
}
const err = (code: number) => new (WebPushError as unknown as new (c: number) => Error)(code);

beforeEach(() => {
  send.mockReset();
  (globalThis as { __basketPushFake?: unknown }).__basketPushFake = undefined;
  env(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('pushReady', () => {
  it('is true with all three right', () => expect(pushReady()).toBe(true));
  it('is false with the private key missing', () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    expect(pushReady()).toBe(false);
  });
  it('is false with the public key missing', () => {
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
    expect(pushReady()).toBe(false);
  });
  it('is false when the subject has no mailto: or https:', () => {
    vi.stubEnv('VAPID_SUBJECT', 'me@example.com');
    expect(pushReady()).toBe(false);
  });
  it('accepts an https: subject', () => {
    vi.stubEnv('VAPID_SUBJECT', 'https://basket.test/contact');
    expect(pushReady()).toBe(true);
  });
  it('is true with PUSH_FAKE=1 and no keys', () => {
    env(false);
    vi.stubEnv('PUSH_FAKE', '1');
    expect(pushReady()).toBe(true);
  });
});

describe('sendPush', () => {
  it('refuses a disallowed endpoint as gone, without sending', async () => {
    expect(await sendPush({ ...SUB, endpoint: 'https://evil.example/x' }, PAYLOAD, OPTS)).toBe('gone');
    expect(send).not.toHaveBeenCalled();
  });
  it('PUSH_FAKE=1 records and returns ok', async () => {
    vi.stubEnv('PUSH_FAKE', '1');
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('ok');
    expect(sentByFake()).toEqual([{ endpoint: SUB.endpoint, payload: PAYLOAD }]);
    expect(send).not.toHaveBeenCalled();
  });
  it('keeps at most 200 fake sends', async () => {
    vi.stubEnv('PUSH_FAKE', '1');
    for (let i = 0; i < 205; i++) await sendPush(SUB, `p${i}`, OPTS);
    expect(sentByFake()).toHaveLength(200);
    expect(sentByFake()[199].payload).toBe('p204');
  });
  it('rejects push_not_configured without a private key', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    await expect(sendPush(SUB, PAYLOAD, OPTS)).rejects.toThrow('push_not_configured');
    expect(send).not.toHaveBeenCalled();
  });
  it('sends with TTL, urgency, timeout and the three vapid details', async () => {
    send.mockResolvedValue({ statusCode: 201 });
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('ok');
    expect(send).toHaveBeenCalledWith({ endpoint: SUB.endpoint, keys: { p256dh: 'p256-dummy', auth: 'auth-dummy' } }, PAYLOAD, {
      TTL: 1800,
      urgency: 'high',
      timeout: 4000,
      vapidDetails: { subject: 'mailto:owner@example.test', publicKey: 'dummy-public', privateKey: 'dummy-private' },
    });
  });
  it.each([[410], [404]])('%i is gone', async (code) => {
    send.mockRejectedValue(err(code));
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('gone');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each([[413], [400], [403]])('%i is failed with one call', async (code) => {
    send.mockRejectedValue(err(code));
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('failed');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('retries once after a 500', async () => {
    send.mockRejectedValueOnce(err(500)).mockResolvedValueOnce({ statusCode: 201 });
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('ok');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('fails after two 500s', async () => {
    send.mockRejectedValue(err(500));
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('failed');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('retries a network error once, and treats a gone answer on the retry as gone', async () => {
    send.mockRejectedValueOnce(new Error('ETIMEDOUT')).mockRejectedValueOnce(err(410));
    expect(await sendPush(SUB, PAYLOAD, OPTS)).toBe('gone');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('never logs the endpoint, the payload or the error', async () => {
    const spies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    send.mockRejectedValue(err(500));
    await sendPush(SUB, PAYLOAD, OPTS);
    send.mockRejectedValue(err(410));
    await sendPush(SUB, PAYLOAD, OPTS);
    send.mockResolvedValue({ statusCode: 201 });
    await sendPush(SUB, PAYLOAD, OPTS);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});
