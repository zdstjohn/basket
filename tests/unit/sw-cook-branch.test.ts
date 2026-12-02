/* eslint-disable @typescript-eslint/no-explicit-any -- a fake worker scope */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const nav = createRequire(import.meta.url)("../../public/sw-nav.js");

// Runs public/sw.js against a fake worker scope and returns its listeners.
function boot(opts: { fetch: () => Promise<unknown>; kept?: unknown; puts: string[]; sleep?: boolean }) {
  const listeners: Record<string, (e: any) => void> = {};
  const cache = {
    put: async (p: string) => void opts.puts.push(p),
    match: async () => opts.kept,
    keys: async () => [],
  };
  const self: any = {
    ...nav,
    location: { origin: "https://x.test" },
    addEventListener: (t: string, f: (e: any) => void) => (listeners[t] = f),
    cookieStore: undefined,
    skipWaiting() {},
  };
  const ctx: any = {
    self,
    importScripts() {},
    caches: { open: async () => cache, match: async () => opts.kept, keys: async () => [], delete: async () => true },
    fetch: opts.fetch,
    setTimeout: (f: () => void) => (opts.sleep ? f() : 0),
    Response: { error: () => "error", redirect: (to: string) => ({ to }) },
    URL,
    Headers,
    trimStatic: async () => {},
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), ctx);
  return listeners.fetch;
}

function navigate(handler: (e: any) => void) {
  let answer: Promise<unknown> | undefined;
  const waits: Promise<unknown>[] = [];
  handler({
    request: { method: "GET", mode: "navigate", url: "https://x.test/cook" },
    respondWith: (p: Promise<unknown>) => (answer = p),
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  });
  return { answer: answer!, waits };
}

describe("the /cook navigation in sw.js", () => {
  it("serves the network's answer and never caches it", async () => {
    const puts: string[] = [];
    const h = boot({ fetch: async () => "net", puts });
    const { answer, waits } = navigate(h);
    expect(await answer).toBe("net");
    await Promise.all(waits);
    expect(puts).toEqual([]);
  });

  it("serves the kept copy when the network fails", async () => {
    const puts: string[] = [];
    const h = boot({ fetch: () => Promise.reject(new Error("off")), kept: "kept", puts });
    const { answer, waits } = navigate(h);
    expect(await answer).toBe("kept");
    await Promise.all(waits);
    expect(puts).toEqual([]);
  });

  it("falls back to an error when nothing is kept", async () => {
    const h = boot({ fetch: () => Promise.reject(new Error("off")), puts: [] });
    expect(await navigate(h).answer).toBe("error");
  });

  it("serves the kept copy on a slow network only for someone signed in who it was saved for", async () => {
    // cookieStore is absent in the fake scope, so savedForUser refuses the copy: the slow network is waited for.
    const h = boot({ fetch: () => new Promise((r) => setTimeout(() => r("net"), 20)), kept: { headers: { get: () => "u1" } }, puts: [], sleep: true });
    expect(await navigate(h).answer).toBe("net");
  });
});
