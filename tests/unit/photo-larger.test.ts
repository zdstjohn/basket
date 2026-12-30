// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureLarger, resetEnsureLarger } from "@/lib/photos/ensure-larger";
import { isSmall, plate } from "@/lib/photos/plate";

describe("the photo on a laptop's left page", () => {
  it("fills the page when it has the pixels, or is not measured yet; a small one is never wider than it is", () => {
    for (const w of [null, undefined, 0, 900, 1600]) {
      expect(plate(w).page).toBeUndefined();
      expect(plate(w).className).not.toContain("--bk-own");
    }
    expect(plate(636).page).toEqual({ "--bk-own": "636px" });
    expect(plate(636).className).toContain("wide:max-w-[var(--bk-own)]");
    expect([0, 636, 899, 900].map(isSmall)).toEqual([false, true, true, false]);
  });
});

describe("ensureLarger", () => {
  const small = {
    id: "m1", photo_path: null, photo_url: "https://img.spoonacular.com/recipes/1-636x393.jpg", photo_width: 636, source_url: "https://www.example.com/soup",
  };
  const post = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => new Response("{}", { status: 200 }));
  const ids = () => post.mock.calls.map((c) => JSON.parse(c[1].body).mealId);
  beforeEach(async () => {
    await resetEnsureLarger();
    localStorage.clear();
    post.mockClear();
    vi.stubGlobal("fetch", post);
  });

  it("asks only about small photos from Spoonacular whose own page can be read", async () => {
    ensureLarger([
      small,
      { ...small, id: "wide", photo_width: 1200 },
      { ...small, id: "unmeasured", photo_width: null },
      { ...small, id: "ours", photo_path: "h/1.jpg" },
      { ...small, id: "elsewhere", photo_url: "https://www.example.com/s.jpg" },
      { ...small, id: "no-page", source_url: null },
      { ...small, id: "their-page", source_url: "https://spoonacular.com/soup-1" },
    ]);
    await resetEnsureLarger();
    expect(ids()).toEqual(["m1"]);
  });

  it("asks once per device, and again another time when the server could not answer", async () => {
    post.mockResolvedValueOnce(new Response("{}", { status: 503 }));
    ensureLarger([small]);
    await resetEnsureLarger();
    ensureLarger([small]);
    await resetEnsureLarger();
    ensureLarger([small]);
    await resetEnsureLarger();
    expect(ids()).toEqual(["m1", "m1"]);
  });
});
