/* eslint-disable @typescript-eslint/no-explicit-any -- a fake worker scope */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const nav = req("../../public/sw-nav.js");
const trim = req("../../public/sw-trim.js");
const ORIGIN = "https://x.test";
const HTML = (p: string) => `<script src="/_next/static/chunks/shared.js"></script><script src="/_next/static/chunks${p.replace(/\//g, "_")}.js"></script>`;

// Runs public/sw.js with a real Map-backed cache and a fake network. `fail` paths reject.
function boot(opts: { fail?: string[]; cookieStore?: unknown; offline?: boolean; slow?: boolean } = {}) {
  let slowPages = false;
  const listeners: Record<string, (e: any) => void> = {};
  const store = new Map<string, Response>();
  const fetched: string[] = [];
  const key = (r: any) => (typeof r === "string" ? r : new URL(r.url).pathname);
  const cache = {
    match: async (r: any) => store.get(key(r))?.clone(),
    put: async (r: any, res: Response) => void store.set(key(r), res),
    keys: async () => [...store.keys()].map((p) => ({ url: ORIGIN + p })),
    delete: async (r: any) => store.delete(key(r)),
  };
  const fetch = async (r: any) => {
    const p = key(r);
    fetched.push(p);
    if (opts.offline || opts.fail?.includes(p)) throw new Error("offline");
    if (slowPages && !p.startsWith("/_next/")) return new Promise<Response>(() => {});
    return new Response(p.startsWith("/_next/") ? "js" : HTML(p));
  };
  const self: any = {
    ...nav,
    ...trim,
    location: { origin: ORIGIN },
    addEventListener: (t: string, f: (e: any) => void) => (listeners[t] = f),
    cookieStore: opts.cookieStore,
    skipWaiting() {},
    clients: { claim: async () => {} },
  };
  const ctx: any = {
    self,
    importScripts() {},
    caches: { open: async () => cache, match: (r: any) => cache.match(r), keys: async () => [], delete: async () => (store.clear(), true) },
    fetch,
    setTimeout: (f: () => void) => setTimeout(f, 0),
    // A worker resolves a relative redirect against its own address; Node needs the origin spelled out.
    Response: class extends Response {
      static redirect(to: string, status?: number) {
        return Response.redirect(new URL(to, ORIGIN).href, status);
      }
    },
    Headers,
    URL,
    trimStatic: trim.trimStatic,
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), ctx);
  const message = async (data: unknown) => {
    const replies: any[] = [];
    const waits: Promise<unknown>[] = [];
    listeners.message({ data, source: { postMessage: (m: unknown) => replies.push(m) }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    return replies;
  };
  const navigate = async (path: string, slow = false) => {
    slowPages = slow;
    let answer: Promise<any> | undefined;
    const waits: Promise<unknown>[] = [];
    listeners.fetch({
      request: { method: "GET", mode: "navigate", url: ORIGIN + path },
      respondWith: (p: Promise<any>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    if (slow) return Promise.race([answer!, new Promise((r) => setTimeout(() => r("still waiting"), 50))]);
    const out = await answer;
    await Promise.all(waits.map((w) => w.catch(() => {})));
    return out;
  };
  return { store, fetched, message, navigate };
}

const ALL = ["/week", "/list", "/cook", "/favorites"];

describe("precache-all in sw.js", () => {
  it("saves all five screens and says ok", async () => {
    const w = boot();
    const [reply] = await w.message({ type: "precache-all", pages: ALL, user: "u1" });
    expect(reply.type).toBe("precached");
    expect(reply.ok).toBe(true);
    expect(Object.keys(reply.pages).sort()).toEqual([...ALL].sort());
    for (const p of ALL) expect(reply.pages[p]).toEqual({ ok: true, asked: 3, kept: 3 });
    expect(w.store.has("/__offline/favorites.json")).toBe(true);
  });

  it("is not ok when one screen misses a file, and the others still are", async () => {
    const w = boot({ fail: ["/_next/static/chunks_cook.js"] });
    const [reply] = await w.message({ type: "precache-all", pages: ALL });
    expect(reply.ok).toBe(false);
    expect(reply.pages["/cook"]).toEqual({ ok: false, asked: 3, kept: 1 });
    expect(reply.pages["/list"].ok).toBe(true);
  });

  it("ignores pages it does not keep", async () => {
    const w = boot();
    const [reply] = await w.message({ type: "precache-all", pages: ["/list", "/household", "https://evil.test/x"] });
    expect(Object.keys(reply.pages)).toEqual(["/list"]);
    expect(w.fetched).not.toContain("/household");
  });

  it("two messages at once download each file once, and both get an answer", async () => {
    const w = boot();
    const [a, b] = await Promise.all([w.message({ type: "precache-all", pages: ALL }), w.message({ type: "precache-all", pages: ALL })]);
    expect(a[0].ok && b[0].ok).toBe(true);
    expect(w.fetched.filter((p) => p === "/_next/static/chunks/shared.js")).toHaveLength(1);
  });

  it("stamps the copy with the user from the message when the browser has no cookieStore (iPhone)", async () => {
    const w = boot();
    await w.message({ type: "precache-all", pages: ["/list"], user: "u1" });
    expect(w.store.get("/list")!.headers.get("x-basket-saved-for")).toBe("u1");
  });

  it("the old precache message still answers in its old shape", async () => {
    const w = boot();
    const [reply] = await w.message({ type: "precache", page: "/list", assets: [] });
    expect(reply).toEqual({ type: "precached", page: "/list", ok: true });
  });
});

describe("weak signal on iPhone (no cookieStore)", () => {
  async function savedFor(user: string, asker: string) {
    const w = boot({ slow: true });
    await w.message({ type: "precache-all", pages: ["/list"], user });
    if (asker !== user) await w.message({ type: "precache-all", pages: [], user: asker });
    return w.navigate("/list", true);
  }
  it("opens the saved list early for the user it was saved for", async () => {
    const res = await savedFor("u1", "u1");
    expect(res.headers.get("x-basket-saved-for")).toBe("u1");
  });
  it("waits for the network when someone else is signed in now", async () => {
    expect(await savedFor("u1", "u2")).toBe("still waiting");
  });
});

describe("whose copy it is, across worker restarts and sign-out", () => {
  it("a fresh worker (iPhone cold open) still knows the last user the pages named", async () => {
    const w = boot({ slow: true });
    await w.message({ type: "precache-all", pages: ["/list"], user: "u1" });
    const cold = boot({ slow: true });
    for (const [k, v] of w.store) cold.store.set(k, v);
    const res = await cold.navigate("/list", true);
    expect(res.headers.get("x-basket-saved-for")).toBe("u1");
  });
  it("clear (sign-out) forgets the user too", async () => {
    const w = boot({ slow: true });
    await w.message({ type: "precache-all", pages: ["/list"], user: "u1" });
    const copy = w.store.get("/list")!;
    await w.message({ type: "clear" });
    w.store.set("/list", copy);
    expect(await w.navigate("/list", true)).toBe("still waiting");
  });
});

describe("no-signal navigations in stage 0", () => {
  it("/cook opens its kept copy", async () => {
    const w = boot();
    await w.message({ type: "precache-all", pages: ALL });
    const off = boot({ offline: true });
    for (const [k, v] of w.store) off.store.set(k, v);
    const res = await off.navigate("/cook");
    expect(await res.text()).toContain("chunks_cook.js");
  });
  it("/week goes to the kept list, since This week cannot load its data offline yet", async () => {
    const w = boot();
    await w.message({ type: "precache-all", pages: ALL });
    const off = boot({ offline: true });
    for (const [k, v] of w.store) off.store.set(k, v);
    const res = await off.navigate("/week");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/list");
  });
});
