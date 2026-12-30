// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bootHand, chooseHand, HAND_BOOT_SCRIPT, HAND_KEY, readHand, watchHand } from "@/lib/hand";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-hand");
});

function withBlockedStorage(run: () => void) {
  const real = Object.getOwnPropertyDescriptor(window, "localStorage")!;
  Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
  try {
    run();
  } finally {
    Object.defineProperty(window, "localStorage", real);
  }
}

describe("hand", () => {
  it("is right until someone chooses, and for a junk value", () => {
    bootHand(HAND_KEY);
    expect(document.documentElement.dataset.hand).toBe("right");
    localStorage.setItem(HAND_KEY, "both");
    bootHand(HAND_KEY);
    expect(readHand()).toBe("right");
  });

  it("the boot script brings back the stored choice", () => {
    chooseHand("left");
    expect(localStorage.getItem(HAND_KEY)).toBe("left");
    document.documentElement.removeAttribute("data-hand");
    new Function(HAND_BOOT_SCRIPT)();
    expect(readHand()).toBe("left");
  });

  it("still applies where storage is blocked", () => {
    withBlockedStorage(() => {
      expect(() => new Function(HAND_BOOT_SCRIPT)()).not.toThrow();
      expect(readHand()).toBe("right");
      chooseHand("left");
      expect(readHand()).toBe("left");
    });
  });

  it("tells whoever watches", async () => {
    const seen = vi.fn();
    const stop = watchHand(seen);
    chooseHand("left");
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    stop();
  });
});
