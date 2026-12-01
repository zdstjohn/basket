import { toFacts } from '@/lib/db/queries/meals';
import type { MealRow } from '@/lib/db/rows';
import { quickReason, titleSaysMakeAhead, type QuickReason } from '@/lib/domain/busy';
import { cookMethod } from '@/lib/domain/method';
import { formatMinutes } from '@/lib/week/format';
import type { RecipeOption } from './provider';

/**
 * Why a search result is quick, or null. Its minutes and steps are read here only, in the browser, while the results
 * are on screen: nothing from a search result is stored by this.
 */
export function optionQuick(o: Pick<RecipeOption, 'title' | 'totalMinutes' | 'steps'>): QuickReason | null {
  return quickReason({
    totalMinutes: o.totalMinutes,
    method: cookMethod(o.title, o.steps.length ? o.steps : null),
    makeAhead: titleSaysMakeAhead(o.title),
  });
}

/** Why a saved meal is quick, or null (a meal with no facts is never quick). */
export function mealQuick(row: MealRow): QuickReason | null {
  const f = toFacts(row);
  return quickReason({ totalMinutes: f.totalMinutes, method: f.method, makeAhead: f.makeAhead || titleSaysMakeAhead(row.name) });
}

/** With `on`, only the items that have a reason, in their order; `hidden` counts the rest. */
export function quickSplit<T>(items: T[], reason: (t: T) => QuickReason | null, on: boolean): { shown: T[]; hidden: number } {
  if (!on) return { shown: items, hidden: 0 };
  const shown = items.filter((t) => reason(t) !== null);
  return { shown, hidden: items.length - shown.length };
}

/** The line under a quick-only list and its button; null when nothing is hidden. */
export function hiddenLine(kind: 'results' | 'favorites', shown: number, hidden: number): { text: string; action: string } | null {
  if (hidden === 0) return null;
  const all = `Show all ${shown + hidden}`;
  if (kind === 'results') {
    if (shown === 0) {
      const text = hidden === 1 ? 'This one isn’t quick, or doesn’t say how long it takes.' : `None of these ${hidden} are quick, or they don’t say how long they take.`;
      return { text, action: all };
    }
    return {
      text: hidden === 1 ? '1 more takes longer, or doesn’t say how long.' : `${hidden} more take longer, or don’t say how long.`,
      action: all,
    };
  }
  if (shown === 0) return { text: 'None of your favorites are marked quick yet.', action: all };
  return { text: `${shown} of your ${shown + hidden} favorites are quick.`, action: all };
}

/** "1 hr 10 min" for a planned dinner that is not quick, on a busy night, with a saved time; else null. No warning. */
export function slowNote(row: MealRow, busy: boolean): string | null {
  if (!busy || mealQuick(row) !== null) return null;
  const minutes = toFacts(row).totalMinutes;
  return minutes === null ? null : formatMinutes(minutes);
}
