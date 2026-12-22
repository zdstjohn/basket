import { beforeEach, describe, expect, it, vi } from "vitest";

// React's cache() only remembers inside a request render, so stand in a cache that remembers until `endRender`.
const memo = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("react", () => ({
  cache: <A extends unknown[], R>(fn: (...a: A) => R) => {
    return (...a: A): R => {
      if (!memo.has(fn)) memo.set(fn, fn(...a));
      return memo.get(fn) as R;
    };
  },
}));
const query = vi.hoisted(() => vi.fn(async () => ({ household: { id: "h1" }, people: 2 })));
vi.mock("@/lib/db/queries/household", () => ({ getMyHome: query }));
vi.mock("@/lib/db/server", () => ({ createServerClient: async () => ({}) }));
const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  }),
);
vi.mock("next/navigation", () => ({ redirect }));

import { getMyHomeOnce, getMyHouseholdOnce } from "@/lib/db/queries/household-server";

describe("getMyHouseholdOnce", () => {
  beforeEach(() => {
    memo.clear();
    query.mockReset();
    query.mockImplementation(async () => ({ household: { id: "h1" }, people: 2 }));
    redirect.mockClear();
  });
  it("two calls in one render make one query", async () => {
    const [a, b] = [await getMyHouseholdOnce(), await getMyHouseholdOnce()];
    expect(a).toBe(b);
    expect(query).toHaveBeenCalledTimes(1);
  });
  // Audit, Dec 21: the layout counted the people in a third trip, after sign-in and the household, on every page.
  it("the layout's household and its number of people come from the same one query as the page's household", async () => {
    const [home, page] = await Promise.all([getMyHomeOnce(), getMyHouseholdOnce()]);
    expect(home).toEqual({ household: { id: "h1" }, people: 2 });
    expect(page).toEqual({ id: "h1" });
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("a new render asks again", async () => {
    await getMyHouseholdOnce();
    memo.clear();
    await getMyHouseholdOnce();
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("a signed-out request (the database refuses the read) goes to sign-in instead of failing", async () => {
    query.mockImplementation(async () => {
      throw Object.assign(new Error("permission denied for table households"), { code: "42501" });
    });
    await expect(getMyHouseholdOnce()).rejects.toMatchObject({ message: "NEXT_REDIRECT", to: "/login" });
    expect(redirect).toHaveBeenCalledWith("/login");
  });
  it("any other database error still fails loudly", async () => {
    query.mockImplementation(async () => {
      throw Object.assign(new Error("connection reset"), { code: "08006" });
    });
    await expect(getMyHouseholdOnce()).rejects.toThrow("connection reset");
    expect(redirect).not.toHaveBeenCalled();
  });
});
