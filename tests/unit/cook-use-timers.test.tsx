// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeContext {
  static state: "running" | "suspended" = "running";
  static beeps = 0;
  state: string = FakeContext.state;
  currentTime = 0;
  destination = {};
  resume(): Promise<void> {
    this.state = FakeContext.state;
    return Promise.resolve();
  }
  createOscillator() {
    return { type: "", frequency: { value: 0 }, connect: vi.fn(), start: () => void FakeContext.beeps++, stop: vi.fn() };
  }
  createGain() {
    return { gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  }
}

let root: Root | null = null;

async function mount() {
  vi.resetModules();
  const ring = await import("@/lib/cook/ring");
  const { useTimers } = await import("@/components/cook/useTimers");
  function Probe() {
    useTimers();
    return null;
  }
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  act(() => root!.render(<Probe />));
  return ring;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeContext.state = "running";
  FakeContext.beeps = 0;
  vi.stubGlobal("AudioContext", FakeContext);
  localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("useTimers on unmount", () => {
  it("stops a ring in progress", async () => {
    const r = await mount();
    r.unlockSound();
    expect(r.ring()).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    const during = FakeContext.beeps;
    expect(during).toBeGreaterThanOrEqual(2);
    act(() => root!.unmount());
    root = null;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeContext.beeps).toBe(during);
  });

  it("clears an owed ring, so a later tap starts nothing", async () => {
    const r = await mount();
    r.unlockSound();
    FakeContext.state = "suspended";
    expect(r.ring()).toBe(false);
    act(() => root!.unmount());
    root = null;
    FakeContext.state = "running";
    r.unlockSound();
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeContext.beeps).toBe(0);
  });
});
