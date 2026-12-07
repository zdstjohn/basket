import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const sent = vi.fn(() => [
  { endpoint: "https://fcm.googleapis.com/fcm/send/a", payload: "one" },
  { endpoint: "https://fcm.googleapis.com/fcm/send/b", payload: "two" },
]);
vi.mock("@/lib/push/send", () => ({ sentByFake: () => sent() }));

import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/test/push/route";

const get = (query = "") => GET(new Request(`http://x.test/api/test/push${query}`));

beforeEach(() => {
  vi.unstubAllEnvs();
  sent.mockClear();
  vi.stubEnv("E2E", "1");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("PUSH_FAKE", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/test/push", () => {
  it("lists what the fake was asked to send when every guard holds", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { sent: unknown[] }).sent).toHaveLength(2);
  });

  it("filters by ?endpoint=", async () => {
    const res = await get(`?endpoint=${encodeURIComponent("https://fcm.googleapis.com/fcm/send/b")}`);
    expect(await res.json()).toEqual({ sent: [{ endpoint: "https://fcm.googleapis.com/fcm/send/b", payload: "two" }] });
  });

  it("is 404 without E2E=1", async () => {
    vi.stubEnv("E2E", "");
    expect((await get()).status).toBe(404);
  });

  it("is 404 on Vercel", async () => {
    vi.stubEnv("VERCEL", "1");
    expect((await get()).status).toBe(404);
  });

  it("is 404 when the database is not local", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    expect((await get()).status).toBe(404);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect((await get()).status).toBe(404);
  });

  it("is 404 without PUSH_FAKE=1", async () => {
    vi.stubEnv("PUSH_FAKE", "");
    expect((await get()).status).toBe(404);
    expect(sent).not.toHaveBeenCalled();
  });

  it("answers 404 to every other method", () => {
    for (const m of [POST, PUT, PATCH, DELETE]) expect(m().status).toBe(404);
  });
});
