import { MAX_STEP_CHARS, MAX_STEPS } from '@/lib/domain/method';
import { findTimes } from '@/lib/cook/timers';

// A leading "1." "2)" "-" "•" "*" or "Step 3:" is the numbering, not the step. "1.5 cups" is not numbering.
const MARK = /^(?:step\s*\d+\s*[:.)-]\s*|\d+[.)](?=\s|\p{L})\s*|•\s*|[-*–—]\s+)/iu;

/** One step per non-blank line, with the numbering or bullet at the front taken off. */
export function splitPastedSteps(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim().replace(MARK, '').trim();
    if (line) out.push(line);
  }
  return out;
}

/** What the Add the steps box shows under the text, and whether Save may be pressed. */
export function pasteCheck(text: string): { steps: string[]; line: string; warning: string | null; ok: boolean } {
  const all = splitPastedSteps(text);
  const steps = all.slice(0, MAX_STEPS);
  if (steps.length === 0) return { steps, line: '', warning: null, ok: false };
  const timers = steps.reduce((n, s) => n + findTimes(s).length, 0);
  const line = `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}${timers > 0 ? ` · ${timers} ${timers === 1 ? 'timer' : 'timers'} found` : ''}`;
  const long = all.findIndex((s) => s.length > MAX_STEP_CHARS);
  if (long >= 0) {
    return { steps, line, warning: `Step ${long + 1} is longer than 1,000 characters. Put a line break where the next step starts.`, ok: false };
  }
  if (all.length > MAX_STEPS) return { steps, line, warning: `Only the first ${MAX_STEPS} steps are kept.`, ok: true };
  return { steps, line, warning: null, ok: true };
}
