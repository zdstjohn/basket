import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { claimsFrom } from '../helpers/claims';

const saveSubscription = vi.fn();
const deleteSubscription = vi.fn();
const mySubscriptions = vi.fn();
const savePrefs = vi.fn();
vi.mock('@/lib/db/queries/reminders', () => ({
  saveSubscription: (...a: unknown[]) => saveSubscription(...a),
  deleteSubscription: (...a: unknown[]) => deleteSubscription(...a),
  mySubscriptions: (...a: unknown[]) => mySubscriptions(...a),
  savePrefs: (...a: unknown[]) => savePrefs(...a),
}));

import { deviceKind, keyBytes, PUSH_ON_KEY, pushState, READY_MS, syncSubscription, turnOff, turnOffQuietly, turnOn } from '@/lib/push/client';

const ENV = { hasPush: true, isIos: false, standalone: false, permission: 'default', linked: false };
const E = (o: object) => ({ ...ENV, ...o });

describe('pushState', () => {
  it.each([
    [{ hasPush: false, isIos: false, standalone: false, permission: null, linked: false }, 'unsupported'],
    [{ hasPush: false, isIos: true, standalone: false, permission: null, linked: false }, 'needs_home_screen'],
    [{ hasPush: true, isIos: true, standalone: false, permission: 'default', linked: false }, 'needs_home_screen'],
    [{ hasPush: false, isIos: true, standalone: true, permission: null, linked: false }, 'unsupported'],
    [{ hasPush: true, isIos: true, standalone: true, permission: 'default', linked: false }, 'off'],
    [{ hasPush: true, isIos: false, standalone: false, permission: 'denied', linked: false }, 'blocked'],
    [{ hasPush: true, isIos: false, standalone: false, permission: 'granted', linked: true }, 'on'],
    [{ hasPush: true, isIos: false, standalone: false, permission: 'granted', linked: false }, 'off'],
  ])('pushState %j → %s', (env, want) => expect(pushState(env as never)).toBe(want));
  it('stays typed', () => expect(pushState(E({}) as never)).toBe('off'));
});

describe('keyBytes and deviceKind', () => {
  it('decodes a 65 byte key that starts with 4', () => {
    const key = Buffer.from([4, ...Array(64).fill(250)]).toString('base64url');
    const b = keyBytes(key);
    expect(b.length).toBe(65);
    expect(b[0]).toBe(4);
  });
  it('tells phones apart', () => {
    expect(deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('iphone');
    expect(deviceKind('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120')).toBe('android');
    expect(deviceKind('Mozilla/5.0 (X11; Linux x86_64) Chrome/120')).toBe('other');
  });
});

/* ------------------------------------------------------------ a fake browser */

const KEY = Buffer.from([4, ...Array(64).fill(9)]).toString('base64url');
const sbFor = (id: string | null = 'u1') => ({ auth: { getUser: async () => ({ data: { user: id ? { id } : null } }) } }) as never;

let store: Map<string, string>;
let order: string[];
let existing: { endpoint: string; unsubscribe: Mock; toJSON: () => unknown } | null;
let made: ReturnType<typeof makeSub>[];
let subscribe: Mock;
let readyPromise: Promise<unknown>;
let permission: string;
let requestPermission: Mock;
let fetchMock: Mock;

function makeSub(n: number) {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/sub-${n}-0123456789`,
    unsubscribe: vi.fn(async () => true),
    toJSON: () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/sub-${n}-0123456789`, keys: { p256dh: `p256dh-${n}-`.padEnd(30, 'x'), auth: `auth-${n}-`.padEnd(12, 'x') } }),
  };
}

beforeEach(() => {
  store = new Map();
  order = [];
  existing = null;
  made = [];
  permission = 'default';
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', KEY);
  subscribe = vi.fn(async () => {
    order.push('subscribe');
    const s = makeSub(made.length + 1);
    made.push(s);
    existing = s;
    return s;
  });
  const reg = { pushManager: { subscribe: (...a: unknown[]) => subscribe(...a), getSubscription: async () => existing } };
  readyPromise = Promise.resolve(reg);
  requestPermission = vi.fn(async () => {
    order.push('requestPermission');
    permission = permission === 'denied' ? 'denied' : 'granted';
    return permission;
  });
  fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
  const N = function () {} as unknown as { requestPermission: unknown };
  N.requestPermission = requestPermission;
  Object.defineProperty(N, 'permission', { get: () => permission });
  vi.stubGlobal('Notification', N);
  vi.stubGlobal('navigator', {
    serviceWorker: { get ready() { order.push('ready'); return readyPromise; }, getRegistration: async () => ({ pushManager: { getSubscription: async () => existing } }) },
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  for (const f of [saveSubscription, deleteSubscription, mySubscriptions, savePrefs]) f.mockReset();
  saveSubscription.mockResolvedValue('ok');
  mySubscriptions.mockResolvedValue([]);
  savePrefs.mockResolvedValue({});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('turnOn', () => {
  it('asks permission before anything else is awaited', async () => {
    await turnOn(sbFor());
    expect(order[0]).toBe('requestPermission');
  });
  it("is 'blocked' when permission is refused, and never subscribes", async () => {
    permission = 'denied';
    expect(await turnOn(sbFor())).toBe('blocked');
    expect(subscribe).not.toHaveBeenCalled();
  });
  it("on 'taken' subscribes again, once more, then is on, remembers who, and sends the test", async () => {
    saveSubscription.mockResolvedValueOnce('taken').mockResolvedValueOnce('ok');
    expect(await turnOn(sbFor('u9'))).toBe('on');
    expect(made[0].unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(saveSubscription).toHaveBeenCalledTimes(2);
    expect(store.get(PUSH_ON_KEY)).toBe('u9');
    expect(savePrefs).toHaveBeenCalledWith(expect.anything(), {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/push/test', { method: 'POST' });
  });
  it('subscribes with the public key as bytes', async () => {
    await turnOn(sbFor());
    const arg = subscribe.mock.calls[0][0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array };
    expect(arg.userVisibleOnly).toBe(true);
    expect(arg.applicationServerKey.length).toBe(65);
  });
  it('a failed test message does not fail turning on', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await turnOn(sbFor())).toBe('on');
  });
  it("is 'failed' when subscribe throws", async () => {
    subscribe.mockRejectedValue(new Error('no'));
    expect(await turnOn(sbFor())).toBe('failed');
    expect(store.has(PUSH_ON_KEY)).toBe(false);
  });
  it("is 'failed' and unsubscribes what it made when saving throws", async () => {
    saveSubscription.mockRejectedValue(new Error('too_many_devices'));
    expect(await turnOn(sbFor())).toBe('failed');
    expect(made[0].unsubscribe).toHaveBeenCalledTimes(1);
  });
  it("is 'failed' after READY_MS when no worker ever becomes ready", async () => {
    vi.useFakeTimers();
    readyPromise = new Promise(() => {});
    const p = turnOn(sbFor());
    await vi.advanceTimersByTimeAsync(READY_MS + 1);
    expect(await p).toBe('failed');
    expect(subscribe).not.toHaveBeenCalled();
  });
});

describe('turnOff', () => {
  it('deletes the row, unsubscribes and forgets', async () => {
    const s = makeSub(1);
    existing = s;
    store.set(PUSH_ON_KEY, 'u1');
    await turnOff(sbFor());
    expect(deleteSubscription).toHaveBeenCalledWith(expect.anything(), s.endpoint);
    expect(s.unsubscribe).toHaveBeenCalled();
    expect(store.has(PUSH_ON_KEY)).toBe(false);
  });
});

describe('turnOffQuietly', () => {
  it('resolves when the delete rejects', async () => {
    existing = makeSub(1);
    deleteSubscription.mockRejectedValue(new Error('offline'));
    await expect(turnOffQuietly(sbFor())).resolves.toBeUndefined();
  });
  it('still unsubscribes the browser when the delete fails', async () => {
    const s = makeSub(1);
    existing = s;
    store.set(PUSH_ON_KEY, 'u1');
    deleteSubscription.mockRejectedValue(new Error('offline'));
    await turnOffQuietly(sbFor());
    expect(s.unsubscribe).toHaveBeenCalled();
    expect(store.has(PUSH_ON_KEY)).toBe(false);
  });
  it('gives up after 3 s when the delete never settles', async () => {
    vi.useFakeTimers();
    existing = makeSub(1);
    deleteSubscription.mockReturnValue(new Promise(() => {}));
    const p = turnOffQuietly(sbFor());
    await vi.advanceTimersByTimeAsync(3001);
    await expect(p).resolves.toBeUndefined();
  });
});

describe('syncSubscription', () => {
  beforeEach(() => {
    permission = 'granted';
    store.set(PUSH_ON_KEY, 'u1');
  });
  it('saves a browser subscription the server does not have', async () => {
    existing = makeSub(1);
    await syncSubscription(sbFor('u1'));
    expect(saveSubscription).toHaveBeenCalledTimes(1);
  });
  it('does nothing when signed out, even with no key stored', async () => {
    store.delete(PUSH_ON_KEY);
    existing = makeSub(1);
    await syncSubscription(sbFor(null));
    expect(saveSubscription).not.toHaveBeenCalled();
    expect(mySubscriptions).not.toHaveBeenCalled();
  });
  it('does nothing when the server already has it', async () => {
    existing = makeSub(1);
    mySubscriptions.mockResolvedValue([{ endpoint: existing.endpoint }]);
    await syncSubscription(sbFor('u1'));
    expect(saveSubscription).not.toHaveBeenCalled();
  });
  it('subscribes once, silently, when the phone dropped its link', async () => {
    await syncSubscription(sbFor('u1'));
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(saveSubscription).toHaveBeenCalledTimes(1);
  });
  it('does nothing for another person on this phone', async () => {
    store.set(PUSH_ON_KEY, 'someone-else');
    existing = makeSub(1);
    await syncSubscription(sbFor('u1'));
    expect(saveSubscription).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });
  it('does nothing when nobody turned it on', async () => {
    store.clear();
    await syncSubscription(sbFor('u1'));
    expect(subscribe).not.toHaveBeenCalled();
  });
  it('asks no one who is signed in until the phone says reminders are on and allowed', async () => {
    const getUser = vi.fn(async () => ({ data: { user: { id: 'u1' } } }));
    const sb = { auth: { getUser, getClaims: claimsFrom(getUser) } } as never;
    store.clear();
    await syncSubscription(sb);
    store.set(PUSH_ON_KEY, 'u1');
    permission = 'default';
    await syncSubscription(sb);
    expect(getUser).not.toHaveBeenCalled();
    permission = 'granted';
    existing = makeSub(1);
    await syncSubscription(sb);
    expect(getUser).toHaveBeenCalledTimes(1);
  });
  it("stops at 'taken'", async () => {
    existing = makeSub(1);
    saveSubscription.mockResolvedValue('taken');
    await expect(syncSubscription(sbFor('u1'))).resolves.toBeUndefined();
    expect(saveSubscription).toHaveBeenCalledTimes(1);
  });
  it('never asks for permission, and does nothing without it', async () => {
    permission = 'default';
    await syncSubscription(sbFor('u1'));
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(saveSubscription).not.toHaveBeenCalled();
  });
  it('never throws', async () => {
    mySubscriptions.mockRejectedValue(new Error('x'));
    existing = makeSub(1);
    await expect(syncSubscription(sbFor('u1'))).resolves.toBeUndefined();
  });
});
