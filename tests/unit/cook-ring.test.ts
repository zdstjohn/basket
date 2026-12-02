import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeContext {
  static state: 'running' | 'suspended' = 'running';
  static made = 0;
  static beeps = 0;
  static resumes = 0;
  state: string = FakeContext.state;
  currentTime = 0;
  destination = {};
  constructor() {
    FakeContext.made++;
  }
  resume(): Promise<void> {
    FakeContext.resumes++;
    this.state = FakeContext.state;
    return Promise.resolve();
  }
  createOscillator() {
    return { type: '', frequency: { value: 0 }, connect: vi.fn(), start: () => void FakeContext.beeps++, stop: vi.fn() };
  }
  createGain() {
    return { gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  }
}

const nav = navigator as unknown as Record<string, unknown>;
let vibrate: ReturnType<typeof vi.fn>;
let types: string[];

async function load() {
  vi.resetModules();
  return await import('@/lib/cook/ring');
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeContext.state = 'running';
  FakeContext.made = 0;
  FakeContext.beeps = 0;
  FakeContext.resumes = 0;
  vi.stubGlobal('AudioContext', FakeContext);
  vibrate = vi.fn();
  types = [];
  nav.vibrate = vibrate;
  nav.audioSession = {
    set type(v: string) {
      types.push(v);
    },
    get type() {
      return types[types.length - 1] ?? 'auto';
    },
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete nav.vibrate;
  delete nav.audioSession;
});

describe('cook ring', () => {
  it('ring() before any tap returns false, starts nothing and does not throw', async () => {
    const r = await load();
    expect(r.ring()).toBe(false);
    expect(FakeContext.beeps).toBe(0);
  });

  it('beeps once a second for 60 seconds, resuming before each, then stops', async () => {
    const r = await load();
    r.unlockSound();
    expect(r.ring()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeContext.beeps).toBe(1);
    expect(vibrate).toHaveBeenCalledWith(200);
    const resumesBefore = FakeContext.resumes;
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeContext.beeps).toBe(4);
    expect(FakeContext.resumes).toBeGreaterThanOrEqual(resumesBefore + 3);
    await vi.advanceTimersByTimeAsync(120_000);
    const total = FakeContext.beeps;
    expect(total).toBeLessThanOrEqual(61);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeContext.beeps).toBe(total);
  });

  it('an owed ring starts on the next tap', async () => {
    const r = await load();
    r.unlockSound();
    FakeContext.state = 'suspended';
    expect(r.ring()).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeContext.beeps).toBe(0);
    FakeContext.state = 'running';
    r.unlockSound();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeContext.beeps).toBe(1);
  });

  it('stopRing() clears an owed ring', async () => {
    const r = await load();
    r.unlockSound();
    FakeContext.state = 'suspended';
    expect(r.ring()).toBe(false);
    r.stopRing();
    FakeContext.state = 'running';
    r.unlockSound();
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeContext.beeps).toBe(0);
  });

  it('puts audioSession.type to playback while ringing and back to auto, catching a throwing setter', async () => {
    const r = await load();
    r.unlockSound();
    r.ring();
    expect(types).toContain('playback');
    r.stopRing();
    expect(types[types.length - 1]).toBe('auto');
    r.stopRing();
    nav.audioSession = {
      set type(_v: string) {
        throw new Error('no');
      },
    };
    expect(() => {
      r.ring();
      r.stopRing();
      r.stopRing();
    }).not.toThrow();
  });

  it('does not throw with no audioSession and no vibrate', async () => {
    delete nav.vibrate;
    delete nav.audioSession;
    const r = await load();
    expect(() => {
      r.unlockSound();
      r.ring();
      r.stopRing();
    }).not.toThrow();
  });
});
