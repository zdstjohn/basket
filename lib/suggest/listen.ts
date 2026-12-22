/**
 * Talk to Basket's listening: the browser's own speech recognition turns speech into text on the device or the
 * browser maker's service. Basket never receives, keeps or sends audio; it only gets the words.
 */

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  start(): void;
  stop(): void;
}
interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
type RecognitionCtor = new () => Recognition;

function ctorOf(w: Window): RecognitionCtor | null {
  const any = w as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const c = any.SpeechRecognition ?? any.webkitSpeechRecognition;
  return typeof c === 'function' ? (c as RecognitionCtor) : null;
}

const QUIET_ERRORS = new Set(['no-speech', 'aborted']);
/** How long a stop waits for the browser's last words. */
const STOP_WAIT_MS = 1000;

/** True when this browser can turn speech into text. */
export function speechSupported(w: Window = window): boolean {
  return ctorOf(w) !== null;
}

/**
 * Listens once: `onText` gets the whole transcript so far (interim words included); a pause ends it the browser's own
 * way and `onEnd('done')` follows, as does hearing nothing. Any other error, or a start that throws, ends it with
 * `onEnd('unsupported')`. `onEnd` is called exactly once. The returned function stops listening, and ends it within a
 * second even when the browser never answers, so the button can never stay on "Stop listening".
 */
export function listen(
  o: { onText: (text: string) => void; onEnd: (why: 'done' | 'unsupported') => void; lang?: string },
  w: Window = window,
): () => void {
  let ended = false;
  let failed = false;
  const end = (why: 'done' | 'unsupported') => {
    if (ended) return;
    ended = true;
    o.onEnd(why);
  };
  const Ctor = ctorOf(w);
  if (!Ctor) {
    end('unsupported');
    return () => {};
  }
  let r: Recognition;
  try {
    r = new Ctor();
    r.lang = o.lang ?? w.navigator?.language ?? 'en-US';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0]?.transcript ?? '';
      o.onText(text.trim());
    };
    r.onerror = (e) => {
      // Silence, or being stopped, is not a browser that can't listen.
      if (QUIET_ERRORS.has(String((e as { error?: unknown } | null)?.error))) return end('done');
      failed = true;
      end('unsupported');
    };
    r.onend = () => end(failed ? 'unsupported' : 'done');
    r.start();
  } catch {
    end('unsupported');
    return () => {};
  }
  return () => {
    try {
      r.stop();
      setTimeout(() => end('done'), STOP_WAIT_MS);
    } catch {
      end('done');
    }
  };
}
