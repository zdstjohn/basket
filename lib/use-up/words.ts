// Every sentence of Use it up, word for word. The Plan my week words live with Plan my week.
import type { Day } from '@/lib/domain/weeks';
import { DAY_IDS, dayName } from '@/lib/week/format';

export const USE_UP_COPY = {
  title: 'Use it up',
  entryAsk: 'Something about to go bad?',
  entryLink: 'Use it up',
  change: 'Change',
  heading: 'What’s about to go bad?',
  addLabel: 'Add a food',
  add: 'Add',
  recent: 'From your recent lists',
  haveNote: 'For this week these count as “I have it” on your list, so you won’t buy them again.',
  empty: 'Add what won’t last, and we’ll find dinners that use it.',
  dinners: 'Dinners that use them',
  search: 'Search recipes with these',
  fullWeek: 'Every night this week has a dinner. Take one off to make room.',
  noNightsLeft: 'No nights are left this week.',
  full: 'That’s 12. Take one off to add another.',
  repeat: 'That’s already here.',
  offline: 'You’re offline. Connect to change this.',
  failed: 'That didn’t save. Try again.',
  offlineNeedIt: 'You’re offline. Connect to put this back on the list.',
  loadFailed: 'Couldn’t load this week.',
  gone: 'That dinner isn’t saved any more.',
  pick: 'Pick a different dinner',
  anyway: 'Add anyway',
} as const;

/** How many names a line shows before it shortens. */
const NAMES = 3;

/** "a", "a or b", "a, b or c". */
const orList = (foods: string[]): string =>
  foods.length <= 1 ? (foods[0] ?? '') : `${foods.slice(0, -1).join(', ')} or ${foods[foods.length - 1]}`;

/** "Using up: zucchini, bell peppers, brie"; more than three → "Using up: zucchini, bell peppers and 3 more". */
export function usingLine(foods: string[]): string {
  if (foods.length <= NAMES) return `Using up: ${foods.join(', ')}`;
  return `Using up: ${foods.slice(0, 2).join(', ')} and ${foods.length - 2} more`;
}

/** { strong: "Uses 3:", rest: "zucchini, bell peppers, brie" } */
export function usesLine(used: string[]): { strong: string; rest: string } {
  return { strong: `Uses ${used.length}:`, rest: used.join(', ') };
}

/** "None of your saved dinners use zucchini." / "… use zucchini or brie." / "… use a, b or c." */
export function noneLine(foods: string[]): string {
  return `None of your saved dinners use ${orList(foods)}.`;
}

/** The search card line: { strong: "Uses up:", rest: "zucchini, brie" } (three names, then "…"); null for none. */
export function usesUpLine(used: string[]): { strong: string; rest: string } | null {
  if (used.length === 0) return null;
  return { strong: 'Uses up:', rest: `${used.slice(0, NAMES).join(', ')}${used.length > NAMES ? '…' : ''}` };
}

/** "Opens Thursday’s search with these typed in. Nothing is searched until you tap Search." */
export function searchNote(day: Day): string {
  return `Opens ${dayName(day)}’s search with these typed in. Nothing is searched until you tap Search.`;
}

/** No open night left: fullWeek when every night of the week has a dinner, else noNightsLeft (the empty ones are behind us). */
export function noOpenLine(everyNightPlanned: boolean): string {
  return everyNightPlanned ? USE_UP_COPY.fullWeek : USE_UP_COPY.noNightsLeft;
}

export type PlanOutcome = 'added' | 'taken' | 'already' | 'gone' | 'passed';

/** added: "Added Ratatouille with brie to Thursday." · taken: "Thursday was just taken. Try again." · already: "Ratatouille with brie is already on Thursday." · gone: USE_UP_COPY.gone · passed: "Thursday has passed. Try again." */
export function outcomeLine(outcome: PlanOutcome, name: string, day: Day): string {
  const d = dayName(day);
  switch (outcome) {
    case 'added':
      return `Added ${name} to ${d}.`;
    case 'taken':
      return `${d} was just taken. Try again.`;
    case 'already':
      return `${name} is already on ${d}.`;
    case 'gone':
      return USE_UP_COPY.gone;
    case 'passed':
      return `${d} has passed. Try again.`;
  }
}

const ADDED = new RegExp(`^Added .+ to (${DAY_IDS.map(dayName).join('|')})\\.$`);

/** True only for outcomeLine('added', …): the one answer to + that is a good add (the toast's "ok" look). */
export function isAddedLine(say: string): boolean {
  return ADDED.test(say);
}

/** "Zucchini is back on the list and off Use it up." (the row's name, first letter upper case) */
export function backOnLine(itemCanonical: string): string {
  const name = itemCanonical.trim();
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} is back on the list and off Use it up.`;
}
