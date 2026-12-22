import { describe, expect, it, vi } from 'vitest';
import { listen, speechSupported } from '@/lib/suggest/listen';

type Handler = ((e: unknown) => void) | null;
let last: Fake | null = null;
class Fake {
  lang = '';
  interimResults = false;
  continuous = true;
  onresult: Handler = null;
  onerror: Handler = null;
  onend: Handler = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.({}));
  abort = vi.fn();
  constructor() {
    last = this; // eslint-disable-line @typescript-eslint/no-this-alias
  }
}
const win = (o: object) => o as unknown as Window;
const result = (...parts: [string, boolean][]) => ({
  resultIndex: 0,
  results: parts.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
});

describe('speechSupported', () => {
  it('is unsupported with neither constructor', () => {
    expect(speechSupported(win({}))).toBe(false);
    expect(speechSupported(win({ webkitSpeechRecognition: Fake }))).toBe(true);
    expect(speechSupported(win({ SpeechRecognition: Fake }))).toBe(true);
  });
});

describe('listen', () => {
  it('passes interim and final text, then ends done', () => {
    const onText = vi.fn();
    const onEnd = vi.fn();
    listen({ onText, onEnd, lang: 'en-US' }, win({ webkitSpeechRecognition: Fake }));
    const r = last!;
    expect(r.start).toHaveBeenCalled();
    expect(r.interimResults).toBe(true);
    expect(r.continuous).toBe(false);
    expect(r.lang).toBe('en-US');
    r.onresult?.(result(['something', false]));
    r.onresult?.(result(['something quick', true], [' with chicken', false]));
    r.onend?.({});
    expect(onText).toHaveBeenLastCalledWith('something quick with chicken');
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith('done');
  });

  it('an error ends listening and reports unsupported', () => {
    const onEnd = vi.fn();
    listen({ onText: vi.fn(), onEnd }, win({ webkitSpeechRecognition: Fake }));
    last!.onerror?.({ error: 'not-allowed' });
    last!.onend?.({});
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith('unsupported');
  });

  // Audit, Dec 21: silence or a stop is not "this browser can't listen".
  it.each(['no-speech', 'aborted'])('%s ends done, not unsupported', (error) => {
    const onEnd = vi.fn();
    listen({ onText: vi.fn(), onEnd }, win({ webkitSpeechRecognition: Fake }));
    last!.onerror?.({ error });
    last!.onend?.({});
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith('done');
  });

  it('stop() ends listening even when the browser never answers', () => {
    vi.useFakeTimers();
    try {
      class Silent extends Fake {
        stop = vi.fn();
      }
      const onEnd = vi.fn();
      const stop = listen({ onText: vi.fn(), onEnd }, win({ webkitSpeechRecognition: Silent }));
      stop();
      expect(onEnd).not.toHaveBeenCalled(); // the last words may still be on their way
      vi.advanceTimersByTime(1000);
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(onEnd).toHaveBeenCalledWith('done');
      last!.onend?.({});
      expect(onEnd).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a start that throws reports unsupported', () => {
    class Throws extends Fake {
      start = vi.fn(() => {
        throw new Error('nope');
      });
    }
    const onEnd = vi.fn();
    listen({ onText: vi.fn(), onEnd }, win({ SpeechRecognition: Throws }));
    expect(onEnd).toHaveBeenCalledWith('unsupported');
  });

  it('no constructor at all reports unsupported', () => {
    const onEnd = vi.fn();
    listen({ onText: vi.fn(), onEnd }, win({}));
    expect(onEnd).toHaveBeenCalledWith('unsupported');
  });

  it('stop() stops the recognition', () => {
    const onEnd = vi.fn();
    const stop = listen({ onText: vi.fn(), onEnd }, win({ webkitSpeechRecognition: Fake }));
    stop();
    expect(last!.stop).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith('done');
  });
});
