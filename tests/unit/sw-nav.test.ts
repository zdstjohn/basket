import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createChunks, stringToBase64URL } from "@supabase/ssr";
import { describe, expect, it } from "vitest";

type Cookie = { name: string; value: string };
const { offlineStart, raceSaved, saveOnce, precachePlan, stampSaved, sessionUsers, signedInUsers, savedForUser, savedPage, cookNavigation } = createRequire(import.meta.url)(
  "../../public/sw-nav.js",
) as {
  sessionUsers: (cookies: Cookie[]) => string[];
  signedInUsers: (store: { getAll: () => Promise<Cookie[]> } | undefined) => Promise<string[] | null>;
  savedForUser: (hit: Response | undefined, users: string[] | null) => Response | undefined;
  stampSaved: (res: Response, now: number, owner?: string) => Promise<Response>;
  precachePlan: (
    match: (p: string) => Promise<{ headers: { get: (n: string) => string | null } } | undefined>,
    page: string,
    assets: string[],
    now: number,
  ) => Promise<{ page: boolean; assets: string[] }>;
  saveOnce: (
    cache: { match: (p: string) => Promise<unknown>; put: (p: string, r: unknown) => Promise<void> },
    path: string,
    fetchPath: (p: string) => Promise<{ ok: boolean; redirected: boolean }>,
  ) => Promise<void>;
  savedPage: (pathname: string) => string | null;
  cookNavigation: (
    network: Promise<unknown>,
    saved: () => Promise<unknown>,
    ms: number,
    sleep: (ms: number) => Promise<void>,
    early: () => Promise<unknown>,
    fallback: () => unknown | Promise<unknown>,
  ) => Promise<unknown>;
  raceSaved: (
    network: Promise<unknown>,
    saved: () => Promise<unknown>,
    ms: number,
    sleep: (ms: number) => Promise<void>,
    early?: () => Promise<unknown>,
  ) => Promise<unknown>;
  offlineStart: (
    match: (p: string) => Promise<unknown>,
    page: string,
    redirect: (to: string, status: number) => unknown,
  ) => Promise<unknown>;
};

const redirect = (to: string, status: number) => ({ to, status });

describe("offlineStart", () => {
  it("redirects to the saved list", async () => {
    expect(await offlineStart(async () => ({}), "/list", redirect)).toEqual({ to: "/list", status: 302 });
  });
  it("does nothing when the list is not saved", async () => {
    expect(await offlineStart(async () => undefined, "/list", redirect)).toBeNull();
  });
});

describe("raceSaved", () => {
  const never = new Promise<never>(() => {});
  const instant = () => Promise.resolve();
  it("serves the network when it answers before the timer", async () => {
    expect(await raceSaved(Promise.resolve("net"), async () => "saved", 4000, () => never)).toBe("net");
  });
  it("serves the saved page when the timer fires first", async () => {
    expect(await raceSaved(never, async () => "saved", 4000, instant)).toBe("saved");
  });
  it("keeps waiting for the network when the timer fires and nothing is saved", async () => {
    let answer!: (v: string) => void;
    const net = new Promise<string>((r) => (answer = r));
    const out = raceSaved(net, async () => undefined, 4000, instant);
    answer("late");
    expect(await out).toBe("late");
  });
  it("falls back to the saved page when the network fails", async () => {
    expect(await raceSaved(Promise.reject(new Error("offline")), async () => "saved", 4000, () => never)).toBe("saved");
  });
  it("passes the failure on when the network fails and nothing is saved", async () => {
    await expect(raceSaved(Promise.reject(new Error("offline")), async () => undefined, 4000, () => never)).rejects.toThrow("offline");
  });
  it("on the timer asks `early`, not `saved`, and keeps waiting when early has nothing", async () => {
    let answer!: (v: string) => void;
    const net = new Promise<string>((r) => (answer = r));
    const out = raceSaved(net, async () => "saved", 4000, instant, async () => undefined);
    await new Promise((r) => setTimeout(r, 0));
    answer("net");
    expect(await out).toBe("net");
    expect(await raceSaved(never, async () => "saved", 4000, instant, async () => "early")).toBe("early");
  });
  it("a failed network still falls back to `saved`, whatever `early` says", async () => {
    expect(await raceSaved(Promise.reject(new Error("offline")), async () => "saved", 4000, () => never, async () => undefined)).toBe("saved");
  });
  it("hands the timer the wait in milliseconds", async () => {
    const waits: number[] = [];
    await raceSaved(Promise.resolve("net"), async () => "saved", 4000, (ms) => (waits.push(ms), never));
    expect(waits).toEqual([4000]);
  });
});

describe("saveOnce", () => {
  const setup = (have: string[]) => {
    const put: string[] = [];
    const fetched: string[] = [];
    const cache = { match: async (p: string) => (have.includes(p) ? {} : undefined), put: async (p: string) => void put.push(p) };
    const fetchPath = (ok = true, redirected = false) => async (p: string) => (fetched.push(p), { ok, redirected });
    return { cache, put, fetched, fetchPath };
  };
  it("skips a path already saved, with no request", async () => {
    const t = setup(["/list", "/_next/static/a.js"]);
    await saveOnce(t.cache, "/list", t.fetchPath());
    await saveOnce(t.cache, "/_next/static/a.js", t.fetchPath());
    expect(t.fetched).toEqual([]);
    expect(t.put).toEqual([]);
  });
  it("fetches and saves a path that is missing", async () => {
    const t = setup([]);
    await saveOnce(t.cache, "/_next/static/b.js", t.fetchPath());
    expect(t.fetched).toEqual(["/_next/static/b.js"]);
    expect(t.put).toEqual(["/_next/static/b.js"]);
  });
  it("never saves a redirect or an error", async () => {
    const t = setup([]);
    await saveOnce(t.cache, "/list", t.fetchPath(true, true));
    await saveOnce(t.cache, "/x", t.fetchPath(false));
    expect(t.put).toEqual([]);
  });
});

describe("precachePlan", () => {
  const NOW = Date.parse("2026-11-26T12:00:00Z");
  const H = 3600_000;
  const entry = (savedAt?: number) => ({ headers: { get: (n: string) => (n === "x-basket-saved-at" && savedAt !== undefined ? String(savedAt) : null) } });
  const world = (cached: Record<string, ReturnType<typeof entry>>) => async (p: string) => cached[p];
  it("a new asset re-saves the page and fetches only that asset", async () => {
    const m = world({ "/list": entry(NOW - H), "/a.js": entry() });
    expect(await precachePlan(m, "/list", ["/a.js", "/b.js"], NOW)).toEqual({ page: true, assets: ["/b.js"] });
  });
  it("a page saved 25 h ago re-saves", async () => {
    const m = world({ "/list": entry(NOW - 25 * H), "/a.js": entry() });
    expect(await precachePlan(m, "/list", ["/a.js"], NOW)).toEqual({ page: true, assets: [] });
  });
  it("a page saved 1 h ago with every asset cached does not refetch", async () => {
    const m = world({ "/list": entry(NOW - H), "/a.js": entry() });
    expect(await precachePlan(m, "/list", ["/a.js"], NOW)).toEqual({ page: false, assets: [] });
  });
  it("a page with no stamp (saved by an older worker) or no copy re-saves", async () => {
    expect((await precachePlan(world({ "/list": entry() }), "/list", [], NOW)).page).toBe(true);
    expect((await precachePlan(world({}), "/list", [], NOW)).page).toBe(true);
  });
});

describe("stampSaved", () => {
  it("keeps body and status and adds the save time", async () => {
    const out = await stampSaved(new Response("hi", { status: 200, headers: { "content-type": "text/html" } }), 1234);
    expect(out.headers.get("x-basket-saved-at")).toBe("1234");
    expect(out.headers.get("content-type")).toBe("text/html");
    expect(await out.text()).toBe("hi");
  });
});

// Cookies written the way @supabase/ssr writes them: "base64-" + base64url(JSON), split into .0, .1 when long.
const sessionCookies = (userId: string, ref = "abc", pad = 0): Cookie[] =>
  createChunks(`sb-${ref}-auth-token`, "base64-" + stringToBase64URL(JSON.stringify({ access_token: "x".repeat(pad), user: { id: userId } })));

describe("sessionUsers", () => {
  it("reads the user id from a Supabase session cookie", () => {
    expect(sessionUsers(sessionCookies("u-1"))).toEqual(["u-1"]);
  });
  it("joins a session split over several cookies", () => {
    const chunks = sessionCookies("u-2", "abc", 9000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(sessionUsers([...chunks].reverse())).toEqual(["u-2"]);
  });
  it("reads an older plain-JSON cookie", () => {
    expect(sessionUsers([{ name: "sb-abc-auth-token", value: encodeURIComponent(JSON.stringify({ user: { id: "u-3" } })) }])).toEqual(["u-3"]);
  });
  it("is empty with no session cookie, only the code verifier, or a cookie it cannot read", () => {
    expect(sessionUsers([])).toEqual([]);
    expect(sessionUsers([{ name: "sb-abc-auth-token-code-verifier", value: "base64-" + stringToBase64URL(JSON.stringify({ user: { id: "u" } })) }])).toEqual([]);
    expect(sessionUsers([{ name: "sb-abc-auth-token", value: "base64-%%%" }, { name: "other", value: "1" }])).toEqual([]);
  });
});

describe("signedInUsers", () => {
  it("is null when the worker cannot read cookies (no cookieStore, as in Safari) or reading fails", async () => {
    expect(await signedInUsers(undefined)).toBeNull();
    expect(await signedInUsers({ getAll: async () => Promise.reject(new Error("no")) })).toBeNull();
  });
  it("reads the session users from the cookie store", async () => {
    expect(await signedInUsers({ getAll: async () => sessionCookies("u-9") })).toEqual(["u-9"]);
  });
});

describe("savedForUser", () => {
  const saved = (owner?: string) => new Response("page", { headers: owner ? { "x-basket-saved-for": owner } : {} });
  it("hands back the saved page only when it was saved for someone signed in now", () => {
    const hit = saved("u-1");
    expect(savedForUser(hit, ["u-1"])).toBe(hit);
  });
  it("never for another account, for nobody signed in, for an unowned page, or when the worker cannot tell", () => {
    expect(savedForUser(saved("u-1"), ["u-2"])).toBeUndefined();
    expect(savedForUser(saved("u-1"), [])).toBeUndefined();
    expect(savedForUser(saved(), ["u-1"])).toBeUndefined();
    expect(savedForUser(saved("u-1"), null)).toBeUndefined();
    expect(savedForUser(undefined, ["u-1"])).toBeUndefined();
  });
});

describe("stampSaved owner", () => {
  it("records who the page was saved for, and nobody when unknown", async () => {
    expect((await stampSaved(new Response("hi"), 1, "u-1")).headers.get("x-basket-saved-for")).toBe("u-1");
    expect((await stampSaved(new Response("hi"), 1)).headers.get("x-basket-saved-for")).toBeNull();
  });
});

describe("savedPage", () => {
  it.each([["/list", "/list"], ["/cook", "/cook"], ["/week", "/week"], ["/favorites", "/favorites"], ["/week/add", "/week/add"], ["/cook/", null], ["/cooking", null], ["/weekly", null], ["/household", null], ["/week/add?day=mon", null], ["", null]])("savedPage(%s)", (p, want) =>
    expect(savedPage(p)).toBe(want));
});

describe("cookNavigation", () => {
  const never = () => new Promise<void>(() => {});
  const fallback = () => "fallback";

  it("serves the network's answer when it comes first", async () => {
    let called = false;
    const out = await cookNavigation(Promise.resolve("net"), async () => "kept", 10, never, async () => "kept", () => ((called = true), "fb"));
    expect(out).toBe("net");
    expect(called).toBe(false);
  });

  it("serves the kept copy when the network is still out at the timer and early finds it", async () => {
    const out = await cookNavigation(never(), async () => "kept", 10, () => Promise.resolve(), async () => "kept", fallback);
    expect(out).toBe("kept");
  });

  it("keeps waiting for the network when early finds nothing", async () => {
    let answer!: (v: string) => void;
    const network = new Promise<string>((r) => (answer = r));
    const p = cookNavigation(network, async () => "kept", 10, () => Promise.resolve(), async () => undefined, fallback);
    await new Promise((r) => setTimeout(r, 5));
    answer("net");
    expect(await p).toBe("net");
  });

  it("serves the kept copy when the network fails", async () => {
    const out = await cookNavigation(Promise.reject(new Error("off")), async () => "kept", 10, never, async () => undefined, fallback);
    expect(out).toBe("kept");
  });

  it("serves the fallback's answer when the network fails and nothing is kept", async () => {
    const out = await cookNavigation(Promise.reject(new Error("off")), async () => undefined, 10, never, async () => undefined, fallback);
    expect(out).toBe("fallback");
  });
});

const more = createRequire(import.meta.url)("../../public/sw-nav.js") as {
  ALL_PAGES: string[];
  SERVE_OFFLINE: string[];
  assetsIn: (html: string, css: string[]) => string[];
  recordKey: (page: string) => string;
};

describe("pages kept for no signal", () => {
  it("keeps all five screens, serves only the list and cook in stage 0", () => {
    expect(more.ALL_PAGES).toEqual(["/week", "/list", "/cook", "/favorites", "/week/add"]);
    expect(more.SERVE_OFFLINE).toEqual(["/list", "/cook"]);
  });
  it("recordKey nests sub-pages", () => {
    expect(more.recordKey("/week/add")).toBe("/__offline/week/add.json");
    expect(more.recordKey("/list")).toBe("/__offline/list.json");
  });
});

describe("assetsIn", () => {
  const html = readFileSync(new URL("./fixtures/next-page.html", import.meta.url), "utf8");
  it("finds every script and style the built page loads, plus fonts in its CSS", () => {
    const found = more.assetsIn(html, ['@font-face{src:url(/_next/static/media/a1.woff2) format("woff2")}']);
    expect(found).toContain("/_next/static/media/a1.woff2");
    for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) expect(found).toContain(m[1]);
    for (const m of html.matchAll(/<link[^>]+href="(\/_next\/static\/[^"]+)"/g)) expect(found).toContain(m[1]);
    expect(found.every((p) => p.startsWith("/_next/static/") && !/[?#"\\]/.test(p))).toBe(true);
    expect(new Set(found).size).toBe(found.length);
    expect([...found].sort()).toEqual(found);
  });
  it("reads escaped paths inside inline flight data", () => {
    expect(more.assetsIn('self.__next_f.push([1,"2:\\"/_next/static/chunks/x9.js\\"\\n"])', [])).toEqual(["/_next/static/chunks/x9.js"]);
  });
  it("drops a query or hash and finds url() with quotes", () => {
    expect(more.assetsIn('<script src="/_next/static/chunks/a.js?v=1"></script>', ["src:url('/_next/static/media/b.woff2#x')"])).toEqual([
      "/_next/static/chunks/a.js",
      "/_next/static/media/b.woff2",
    ]);
  });
  it("finds nothing in a page with no Next files", () => expect(more.assetsIn("<html></html>", [])).toEqual([]));
});
