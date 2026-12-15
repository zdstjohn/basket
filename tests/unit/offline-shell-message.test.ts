// @vitest-environment jsdom
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_PAGES, readPrecached, saveAllForOffline, offlineSavedNow, resetOfflineSaved } from "@/components/useOfflineShell";

describe("readPrecached", () => {
  it("adds up every screen's counts, ok only when all are", () => {
    expect(
      readPrecached({ type: "precached", ok: false, pages: { "/week": { ok: true, asked: 10, kept: 10 }, "/cook": { ok: false, asked: 8, kept: 7 } } }),
    ).toEqual({ ok: false, kept: 17, asked: 18 });
    expect(readPrecached({ type: "precached", ok: true, pages: { "/list": { ok: true, asked: 3, kept: 3 } } })).toEqual({ ok: true, kept: 3, asked: 3 });
  });
  it("ignores the old single-page reply and anything else", () => {
    expect(readPrecached({ type: "precached", page: "/list", ok: true })).toBeNull();
    expect(readPrecached({ type: "precached", ok: true, pages: {} })).toBeNull();
    expect(readPrecached(null)).toBeNull();
  });
  it("names the same screens as the worker", () => {
    expect(OFFLINE_PAGES).toEqual(createRequire(import.meta.url)("../../public/sw-nav.js").ALL_PAGES);
  });
});

// A fake service worker container: records posts and lets the test answer them.
function fakeWorker() {
  const posts: unknown[] = [];
  let onMessage: ((e: { data: unknown }) => void) | null = null;
  const sw = {
    ready: Promise.resolve({ active: { postMessage: (m: unknown) => posts.push(m) } }),
    addEventListener: (_: string, f: (e: { data: unknown }) => void) => (onMessage = f),
    removeEventListener: () => (onMessage = null),
  };
  const reply = (ok: boolean, kept: number, asked: number) =>
    onMessage?.({ data: { type: "precached", ok, pages: { "/list": { ok, asked, kept } } } });
  return { sw: sw as unknown as ServiceWorkerContainer, posts, reply };
}

describe("saveAllForOffline", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetOfflineSaved();
  });
  it("asks the worker to save every screen for the signed-in user", async () => {
    const w = fakeWorker();
    const stop = saveAllForOffline(w.sw, "u1");
    await vi.waitFor(() => expect(w.posts).toHaveLength(1));
    expect(w.posts[0]).toEqual({ type: "precache-all", pages: OFFLINE_PAGES, user: "u1" });
    stop();
  });
  it("says saved only on an ok answer, with counts until then", async () => {
    const w = fakeWorker();
    const stop = saveAllForOffline(w.sw, undefined);
    await vi.waitFor(() => expect(w.posts).toHaveLength(1));
    w.reply(false, 17, 18);
    expect(offlineSavedNow()).toEqual({ saved: false, kept: 17, asked: 18 });
    w.reply(true, 18, 18);
    expect(offlineSavedNow()).toEqual({ saved: true, kept: 18, asked: 18 });
    stop();
  });
  it("asks again after a failed save", async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const stop = saveAllForOffline(w.sw, "u1");
    await vi.advanceTimersByTimeAsync(0);
    expect(w.posts).toHaveLength(1);
    w.reply(false, 2, 3);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(w.posts).toHaveLength(2);
    w.reply(true, 3, 3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.posts).toHaveLength(2);
    stop();
  });
  it("gives up after 10 failed asks, and starts again on coming back online", async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const stop = saveAllForOffline(w.sw, "u1");
    for (let i = 0; i < 30; i++) {
      await vi.advanceTimersByTimeAsync(0);
      if (w.posts.length > i) w.reply(false, 1, 2);
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(w.posts).toHaveLength(10);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(w.posts).toHaveLength(11);
    stop();
  });
});
