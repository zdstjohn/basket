import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

// The push helpers live inline in sw.js (no importScripts, so the worker installs with fewer fetches); load them from there.
const swSelf: Record<string, unknown> = { addEventListener: () => {}, importScripts: () => {} };
swSelf.self = swSelf;
vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), Object.assign(vm.createContext(swSelf), { importScripts: () => {} }));
const { notificationFrom, openTarget } = swSelf as unknown as {
  notificationFrom: (d: unknown) => { title: string; options: { body: string; tag?: string; data: { url: string } } };
  openTarget: (url: unknown, origin: string) => string;
};

describe('sw-push', () => {
  it('reads a declarative message', () => {
    expect(
      notificationFrom({ web_push: 8030, notification: { title: 'Tomorrow: Chili', body: 'Tonight: soak the dried beans.', navigate: 'https://basket.test/week', tag: 'k' } }),
    ).toEqual({
      title: 'Tomorrow: Chili',
      options: { body: 'Tonight: soak the dried beans.', tag: 'k', data: { url: 'https://basket.test/week' }, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' },
    });
  });
  it('carries the payload’s tag, so a declarative copy and the worker’s collapse to one', () => {
    expect(
      notificationFrom({ web_push: 8030, notification: { title: 'T', body: 'B', navigate: 'https://basket.test/week', tag: 'evening:2026-11-26:wm' } }).options.tag,
    ).toBe('evening:2026-11-26:wm');
  });
  it.each([[null], ['text'], [{}], [{ notification: {} }], [{ notification: { title: 7 } }]])('always has something to show: %j', (d) => {
    const n = notificationFrom(d);
    expect(n.title).toBe('Basket');
    expect(n.options.body).toBe('Open Basket to see what’s next.');
    expect(n.options.data.url).toBe('/week');
  });
  it('only opens our own pages', () => {
    expect(openTarget('https://basket.test/week', 'https://basket.test')).toBe('https://basket.test/week');
    expect(openTarget('https://evil.example/', 'https://basket.test')).toBe('https://basket.test/week');
    expect(openTarget(undefined, 'https://basket.test')).toBe('https://basket.test/week');
    expect(openTarget('/week', 'https://basket.test')).toBe('https://basket.test/week');
    expect(openTarget('https://basket.test.evil.example/', 'https://basket.test')).toBe('https://basket.test/week');
  });
  it('sw.js has both handlers and does not import sw-push.js', () => {
    const sw = readFileSync('public/sw.js', 'utf8');
    expect(sw).not.toContain('sw-push.js"');
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('addEventListener("notificationclick"');
  });
});
