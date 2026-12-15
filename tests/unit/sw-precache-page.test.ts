import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Deps = {
  fetch: (p: string) => Promise<Response>;
  match: (p: string) => Promise<Response | undefined>;
  put: (p: string, r: Response) => Promise<void>;
  owner?: string;
  now: number;
};
const nav = createRequire(import.meta.url)("../../public/sw-nav.js") as {
  precachePage: (page: string, deps: Deps) => Promise<{ ok: boolean; asked: number; kept: number }>;
  recordedAssets: (cache: { match: (p: string) => Promise<Response | undefined> }) => Promise<Set<string> | null>;
  recordKey: (page: string) => string;
  ALL_PAGES: string[];
};

const PAGE = '<link rel="stylesheet" href="/_next/static/chunks/s.css"><script src="/_next/static/chunks/a.js"></script><script src="/_next/static/chunks/b.js"></script>';
const CSS = "@font-face{src:url(/_next/static/media/f.woff2)}";

// A cache and a network. `fail` paths reject on fetch; `badPut` paths throw on put; `redirected` marks the page.
function world(opts: { fail?: string[]; badPut?: string[]; redirected?: boolean; have?: string[] } = {}) {
  const store = new Map<string, Response>();
  for (const p of opts.have ?? []) store.set(p, new Response("x"));
  const puts: string[] = [];
  const fetched: string[] = [];
  const deps: Deps = {
    now: 1000,
    owner: "u1",
    fetch: async (p) => {
      fetched.push(p);
      if (opts.fail?.includes(p)) throw new Error("offline");
      if (p.endsWith(".css")) return new Response(CSS);
      if (p.startsWith("/_next/")) return new Response("js");
      const res = new Response(PAGE);
      if (opts.redirected) Object.defineProperty(res, "redirected", { value: true });
      return res;
    },
    match: async (p) => store.get(p),
    put: async (p, r) => {
      if (opts.badPut?.includes(p)) throw new Error("quota");
      puts.push(p);
      store.set(p, r);
    },
  };
  return { store, puts, fetched, deps };
}

describe("precachePage", () => {
  it("saves every file, then the page, then its record, and says ok", async () => {
    const w = world();
    const out = await nav.precachePage("/list", w.deps);
    expect(out).toEqual({ ok: true, asked: 5, kept: 5 });
    expect(w.puts.slice(-2)).toEqual(["/list", "/__offline/list.json"]);
    expect(JSON.parse(await w.store.get("/__offline/list.json")!.text())).toEqual({
      assets: ["/_next/static/chunks/a.js", "/_next/static/chunks/b.js", "/_next/static/chunks/s.css", "/_next/static/media/f.woff2"],
    });
    expect(w.store.get("/list")!.headers.get("x-basket-saved-for")).toBe("u1");
  });
  it("counts a file that failed to download and is not ok", async () => {
    const w = world({ fail: ["/_next/static/chunks/b.js"] });
    expect(await nav.precachePage("/list", w.deps)).toEqual({ ok: false, asked: 5, kept: 4 });
    expect(w.store.has("/list")).toBe(true);
    expect(w.store.has("/__offline/list.json")).toBe(true);
  });
  it("counts a file the cache refused and does not throw", async () => {
    const w = world({ badPut: ["/_next/static/chunks/a.js"] });
    expect(await nav.precachePage("/list", w.deps)).toEqual({ ok: false, asked: 5, kept: 4 });
  });
  it("keeps nothing when signed out (the page was a redirect)", async () => {
    const w = world({ redirected: true });
    expect(await nav.precachePage("/list", w.deps)).toEqual({ ok: false, asked: 0, kept: 0 });
    expect(w.puts).toEqual([]);
  });
  it("keeps nothing when the page itself cannot be fetched", async () => {
    const w = world({ fail: ["/list"] });
    expect(await nav.precachePage("/list", w.deps)).toEqual({ ok: false, asked: 0, kept: 0 });
    expect(w.puts).toEqual([]);
  });
  it("does not download a file already kept", async () => {
    const w = world({ have: ["/_next/static/chunks/a.js"] });
    expect((await nav.precachePage("/list", w.deps)).ok).toBe(true);
    expect(w.fetched).not.toContain("/_next/static/chunks/a.js");
  });
});

describe("recordedAssets", () => {
  const cacheWith = (records: Record<string, string[]>) => ({
    match: async (p: string) => (p in records ? new Response(JSON.stringify({ assets: records[p] })) : undefined),
  });
  it("is null while any screen's record is missing (new build not complete: trim nothing)", async () => {
    const recs = Object.fromEntries(nav.ALL_PAGES.filter((p) => p !== "/cook").map((p) => [nav.recordKey(p), ["/_next/static/x.js"]]));
    expect(await nav.recordedAssets(cacheWith(recs))).toBeNull();
  });
  it("is null when a record cannot be read", async () => {
    const cache = { match: async () => new Response("not json") };
    expect(await nav.recordedAssets(cache)).toBeNull();
  });
  it("is every file any screen needs once all records exist", async () => {
    const recs = Object.fromEntries(nav.ALL_PAGES.map((p, i) => [nav.recordKey(p), [`/_next/static/${i}.js`, "/_next/static/shared.js"]]));
    const got = await nav.recordedAssets(cacheWith(recs));
    expect(got && [...got].sort()).toEqual(["/_next/static/0.js", "/_next/static/1.js", "/_next/static/2.js", "/_next/static/3.js", "/_next/static/4.js", "/_next/static/shared.js"]);
  });
});
