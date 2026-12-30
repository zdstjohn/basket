import { findTimes } from '@/lib/cook/timers';

/*
 * A recipe page's total time often leaves out the waiting: a pizza "ready in 50 minutes" whose dough rises for 45, or
 * slow cooker wings that say 14 minutes and cook for 4 hours. When the steps say so, the waiting is added.
 */

const WAITING = /\b(?:ris(?:e|es|ing)|proof(?:s|ing)?|doubled?|chill(?:s|ed|ing)?|refrigerat\w*|freez\w*|rest(?:s|ing)?|stand|sit|cool(?:s|ing)?)\b/i;
/** Done the day before, or said about leftovers: never part of tonight. The prep reminders cover the first. */
const NOT_TONIGHT = /\b(?:marinat\w*|soak\w*|overnight|leftovers?|keeps?|store[ds]?|make[- ]ahead|ahead of time|the day before)\b/i;
/** "After 4 hours, remove" repeats a time, "every 3 minutes" is not one. */
const NOT_A_LENGTH = /\b(?:after|every|within|up to|last)\s+(?:the\s+)?(?:last\s+|about\s+)?$/i;
const LONG_WAIT = 30;
const MAX = 2880;

export function withWaiting(total: number | null, steps: string[]): number | null {
  if (total === null) return null;
  let sum = 0;
  let waiting = 0;
  for (const step of steps) {
    for (const sentence of step.split(/(?<=[.!?)])\s*(?=\p{Lu})/u)) {
      if (NOT_TONIGHT.test(sentence)) continue;
      let times = findTimes(sentence).filter((t) => !NOT_A_LENGTH.test(sentence.slice(0, t.at)));
      // "microwave 7 minutes, or slow cooker 6 hours, or oven 45 minutes" is one of them: the shortest.
      if (times.length > 1 && /\bor\b/i.test(sentence.slice(times[0].at, times[times.length - 1].at))) {
        times = [times.reduce((a, b) => (b.seconds < a.seconds ? b : a))];
      }
      for (const t of times) {
        const minutes = Math.round(t.seconds / 60);
        sum += minutes;
        if (minutes > total || (minutes >= LONG_WAIT && WAITING.test(sentence))) waiting += minutes;
      }
    }
  }
  return sum > total && waiting > 0 ? Math.min(MAX, total + waiting) : total;
}
