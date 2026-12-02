// The ring for a finished timer: beeps and a buzz once a second, for at most a minute.
// Touches browser audio, so it lives apart from the pure files. Nothing here throws.

const BEEP_MS = 200;
const BEEP_HZ = 880;
const EVERY_MS = 1000;
const RING_SECONDS = 60;

interface AudioSessionLike {
  type: string;
}

let ctx: AudioContext | null = null;
let owed = false;
let timer: ReturnType<typeof setInterval> | null = null;

function session(): AudioSessionLike | undefined {
  try {
    return (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession;
  } catch {
    return undefined;
  }
}

function setSession(type: 'playback' | 'auto'): void {
  try {
    const s = session();
    if (s) s.type = type;
  } catch {
    // A phone that refuses the setting still rings.
  }
}

function resume(): Promise<void> {
  try {
    return Promise.resolve(ctx?.resume()).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    return Promise.resolve();
  }
}

function beep(): void {
  try {
    if (ctx) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = BEEP_HZ;
      gain.gain.value = 0.4;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + BEEP_MS / 1000);
    }
  } catch {
    // Try again at the next second.
  }
  try {
    navigator.vibrate?.(BEEP_MS);
  } catch {
    // No buzz on this phone.
  }
}

function endBeeps(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  setSession('auto');
}

function begin(): void {
  if (timer !== null) clearInterval(timer);
  owed = false;
  setSession('playback');
  let count = 1;
  beep();
  timer = setInterval(() => {
    if (count >= RING_SECONDS) {
      endBeeps();
      return;
    }
    count += 1;
    void resume().then(beep);
  }, EVERY_MS);
}

/** Inside a tap: create or resume the one AudioContext. Starts a ring that was owed. Never throws. */
export function unlockSound(): void {
  try {
    if (!ctx) {
      const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
        (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      ctx = new Ctor();
    }
    void resume().then(() => {
      if (owed && ctx?.state === 'running') begin();
    });
  } catch {
    // No sound on this phone.
  }
}

/** True when the beeps started. False when sound cannot start now: the ring is owed until the next tap. */
export function ring(): boolean {
  try {
    if (ctx) {
      void resume();
      if (ctx.state === 'running') {
        begin();
        return true;
      }
    }
  } catch {
    // Fall through: the ring is owed.
  }
  owed = true;
  // iOS may take a moment to wake the context after a lock: if it comes up while the ring is still owed, ring then.
  void resume().then(() => {
    if (owed && ctx?.state === 'running') begin();
  });
  return false;
}

/** Stops the beeps, clears an owed ring and gives the phone's audio back. Calling it twice does no harm. */
export function stopRing(): void {
  owed = false;
  endBeeps();
}
