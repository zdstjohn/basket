import { pushConfigured } from './config';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { deleteSubscription, mySubscriptions, saveSubscription, savePrefs } from '@/lib/db/queries/reminders';

type Sb = SupabaseClient<Database>;

export type PushState = 'unsupported' | 'needs_home_screen' | 'blocked' | 'off' | 'on';
/** localStorage key; the value is the id of the person who turned reminders on for this phone. */
export const PUSH_ON_KEY = 'basket:push-on';
/** How long to wait for the service worker. `ready` never settles when no worker is registered (dev, a failed registration). */
export const READY_MS = 5000;
const QUIET_MS = 3000;

type Env = { hasPush: boolean; isIos: boolean; standalone: boolean; permission: NotificationPermission | null; linked: boolean };

export function pushState(env: Env): PushState {
  if (env.isIos && !env.standalone) return 'needs_home_screen';
  if (!env.hasPush) return 'unsupported';
  if (env.permission === 'denied') return 'blocked';
  if (env.permission === 'granted' && env.linked) return 'on';
  return 'off';
}

export function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function deviceKind(ua: string): 'iphone' | 'android' | 'other' {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/** The worker's registration, or null if none is ready within `ms`. */
function readyWithin(ms: number): Promise<ServiceWorkerRegistration | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    navigator.serviceWorker.ready.then(
      (r) => {
        clearTimeout(t);
        resolve(r);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });
}

/** Runs `work`, but never throws and never takes longer than `ms`. */
async function capped(work: () => Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([work(), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  } catch {
    // Quiet on purpose.
  } finally {
    clearTimeout(timer);
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function readPushEnv(sb: Sb): Promise<Env> {
  const hasPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ua = navigator.userAgent;
  const nav = navigator as Navigator & { standalone?: boolean };
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  const permission = 'Notification' in window ? Notification.permission : null;
  let linked = false;
  if (hasPush && permission === 'granted') {
    try {
      const sub = await currentSubscription();
      if (sub) linked = (await mySubscriptions(sb)).some((r) => r.endpoint === sub.endpoint);
    } catch {
      // Not linked as far as we can tell.
    }
  }
  return { hasPush, isIos, standalone, permission, linked };
}

function rowOf(sub: PushSubscription): { endpoint: string; p256dh: string; auth: string; device: 'iphone' | 'android' | 'other' } {
  const j = sub.toJSON();
  return { endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '', device: deviceKind(navigator.userAgent) };
}

const userId = async (sb: Sb): Promise<string | null> => (await sb.auth.getUser()).data.user?.id ?? null;

/** Call straight from the button's click: asking permission is the first await. */
export async function turnOn(sb: Sb): Promise<'on' | 'blocked' | 'failed'> {
  let made: PushSubscription | null = null;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return 'blocked';
    const reg = await readyWithin(READY_MS);
    if (!reg) return 'failed';
    const options = { userVisibleOnly: true, applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!) as BufferSource };
    const subscribe = async (): Promise<PushSubscription> => (made = await reg.pushManager.subscribe(options));

    let sub = await subscribe();
    if ((await saveSubscription(sb, rowOf(sub))) === 'taken') {
      // The endpoint belongs to whoever used this phone before: take a new one.
      await sub.unsubscribe();
      made = null;
      sub = await subscribe();
      if ((await saveSubscription(sb, rowOf(sub))) === 'taken') throw new Error('taken');
    }
    await savePrefs(sb, {});
    const id = await userId(sb);
    if (!id) throw new Error('signed_out');
    localStorage.setItem(PUSH_ON_KEY, id);
    try {
      await fetch('/api/push/test', { method: 'POST' });
    } catch {
      // The test message is a nicety.
    }
    return 'on';
  } catch {
    try {
      await (made as PushSubscription | null)?.unsubscribe();
    } catch {
      // Nothing more to do.
    }
    return 'failed';
  }
}

export async function turnOff(sb: Sb): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    await deleteSubscription(sb, sub.endpoint);
    await sub.unsubscribe();
  }
  localStorage.removeItem(PUSH_ON_KEY);
}

/** For sign-out: never throws, gives up after 3 s. The browser's own subscription goes even when the row can't be deleted. */
export async function turnOffQuietly(sb: Sb): Promise<void> {
  await capped(async () => {
    const sub = await currentSubscription();
    // Side by side, so a delete that fails or hangs can't keep this phone subscribed to the account being left.
    if (sub) await Promise.allSettled([deleteSubscription(sb, sub.endpoint), sub.unsubscribe()]);
    localStorage.removeItem(PUSH_ON_KEY);
  }, QUIET_MS);
}

/** Keeps this phone's link in step with the server. Never prompts and never throws. */
export async function syncSubscription(sb: Sb): Promise<void> {
  try {
    // Local checks first: most opens (nobody turned reminders on here) must cost no auth round trip.
    if (!pushConfigured()) return;
    const on = localStorage.getItem(PUSH_ON_KEY);
    if (!on) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const id = await userId(sb);
    if (!id || on !== id) return;
    const reg = await readyWithin(READY_MS);
    if (!reg) return;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      if ((await mySubscriptions(sb)).some((r) => r.endpoint === sub.endpoint)) return;
      await saveSubscription(sb, rowOf(sub));
      return;
    }
    const made = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!) as BufferSource,
    });
    await saveSubscription(sb, rowOf(made));
  } catch {
    // Quiet on purpose.
  }
}
