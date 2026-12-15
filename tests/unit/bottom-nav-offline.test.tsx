// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { navOffline } from "@/components/BottomNav";

afterEach(() => vi.restoreAllMocks());

describe("navOffline", () => {
  it("with no signal, loads the page in full so the worker can serve the kept copy", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const assign = vi.fn();
    expect(navOffline("/list", assign)).toBe(true);
    expect(assign).toHaveBeenCalledWith("/list");
  });
  it("with signal, leaves the tap to the normal link", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const assign = vi.fn();
    expect(navOffline("/list", assign)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});
