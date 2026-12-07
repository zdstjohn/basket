import { describe, expect, it } from 'vitest';
import { allowedEndpoint, PUSH_HOSTS } from '@/lib/push/hosts';

describe('allowedEndpoint', () => {
  it('lists exactly the four push hosts', () => {
    expect([...PUSH_HOSTS]).toEqual(['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com']);
  });
  it.each([
    ['https://web.push.apple.com/QGx', true],
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/a', true],
    ['https://wns2-by3p.notify.windows.com/w/?token=a', true],
    ['http://fcm.googleapis.com/x', false],
    ['https://fcm.googleapis.com.evil.example/x', false],
    ['https://evil.example/fcm.googleapis.com', false],
    ['https://127.0.0.1/x', false],
    ['https://fcm.googleapis.com:8443/x', false],
    ['not a url', false],
    ['https://push.apple.com.evil.example/', false],
    ['https://fcm.googleapis.com@evil.example/x', false],
    ['https://user@fcm.googleapis.com/x', false],
    ['https://user:pw@fcm.googleapis.com/x', false],
    ['https://xfcm.googleapis.com/x', false],
  ])('allowedEndpoint(%s) = %s', (u, want) => expect(allowedEndpoint(u)).toBe(want));
});
