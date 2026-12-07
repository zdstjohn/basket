import 'server-only';
import { sendNotification, WebPushError } from 'web-push';
import { fakeOn } from '@/lib/fake';
import type { PushSub } from '@/lib/reminders/due';
import { allowedEndpoint } from './hosts';

export type SendResult = 'ok' | 'gone' | 'failed';

const FAKE_KEEP = 200;
const TIMEOUT_MS = 4000; // a send with its one retry takes at most about 8 s

type FakeHolder = { __basketPushFake?: { endpoint: string; payload: string }[] };
const fakeList = (): { endpoint: string; payload: string }[] => {
  const g = globalThis as FakeHolder;
  return (g.__basketPushFake ??= []);
};

/** Push can run: the fake is on, or both VAPID keys are set and the subject is a mailto: or https: address. */
export function pushReady(): boolean {
  if (fakeOn('PUSH_FAKE')) return true;
  const subject = process.env.VAPID_SUBJECT ?? '';
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && (subject.startsWith('mailto:') || subject.startsWith('https:')),
  );
}

/** What the fake has been asked to send (PUSH_FAKE only). Held on globalThis so every route bundle shares it. */
export function sentByFake(): { endpoint: string; payload: string }[] {
  return fakeList();
}

// Never logs: the error carries the endpoint and the response body.
export async function sendPush(sub: PushSub, payload: string, opts: { ttlSeconds: number; urgency: 'normal' | 'high' }): Promise<SendResult> {
  if (!allowedEndpoint(sub.endpoint)) return 'gone';
  if (fakeOn('PUSH_FAKE')) {
    const list = fakeList();
    list.push({ endpoint: sub.endpoint, payload });
    if (list.length > FAKE_KEEP) list.splice(0, list.length - FAKE_KEEP);
    return 'ok';
  }
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!pushReady() || !publicKey || !privateKey || !subject) throw new Error('push_not_configured');

  const attempt = () =>
    sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      TTL: opts.ttlSeconds,
      urgency: opts.urgency,
      timeout: TIMEOUT_MS,
      vapidDetails: { subject, publicKey, privateKey },
    });

  for (let tries = 0; tries < 2; tries++) {
    try {
      await attempt();
      return 'ok';
    } catch (e) {
      if (e instanceof WebPushError) {
        if (e.statusCode === 404 || e.statusCode === 410) return 'gone';
        if (e.statusCode === 400 || e.statusCode === 403 || e.statusCode === 413) return 'failed';
      }
      // anything else: one retry, then give up
    }
  }
  return 'failed';
}
