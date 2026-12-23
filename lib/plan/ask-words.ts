// Every sentence of Plan my week's three questions.
import type { Day } from '@/lib/domain/weeks';
import { dayName } from '@/lib/week/format';

export const ASK_COPY = {
  foodsTitle: 'What do you have?',
  foodsSub: 'Your week is planned around these, and they stay off the shopping list.',
  addLabel: 'Add foods',
  addHint: 'chicken, spinach, rice',
  add: 'Add',
  tooLong: 'That’s a long one. Put a comma between foods.',
  recent: 'From your recent lists',
  nightsTitle: 'Which nights are you cooking?',
  quickNote: 'Quick means 30 minutes or less, a slow cooker, or made ahead.',
  busyNote: 'Your busy nights are already marked.',
  allOff: 'Every night is off. Pick one to cook.',
  weekTitle: 'What kind of week?',
  shopHead: 'How much shopping?',
  less: 'As little as possible',
  lessDetail: 'Dinners that use up the most of what you have',
  normal: 'A normal shop',
  newHead: 'How many new recipes?',
  newNote: 'The rest come from dinners your family already likes. If those run out, we’ll suggest more new ones.',
  noneNote: 'Every dinner is one your family already likes. If those run out, nights are left open.',
  allNewHead: 'New recipes',
  allNewNote: 'You don’t have any favorite dinners yet, so we’ll suggest a recipe for every night. Swap any you don’t like.',
  next: 'Next',
  plan: 'Plan my week',
  offline: 'You’re offline. Plan my week needs a connection.',
  loadFailed: 'Couldn’t load this week.',
} as const;

const joinAnd = (list: string[]): string =>
  list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;

export const countLine = (n: number): string =>
  n === 0 ? 'None of your dinners use these yet' : n === 1 ? '1 of your dinners uses these' : `${n} of your dinners use these`;

export const normalDetail = (budget: string): string => `Family favorites first, within your ${budget}`;

export const alreadyLine = (days: Day[]): string | null =>
  days.length === 0 ? null : `${joinAnd(days.map(dayName))} already ${days.length === 1 ? 'has a dinner' : 'have dinners'}.`;

/** Over the last button: "6 dinners, around the 6 foods you have". */
export function sumLine(cooking: number, foods: number): string {
  const dinners = `${cooking} ${cooking === 1 ? 'dinner' : 'dinners'}`;
  if (foods === 0) return dinners;
  return `${dinners}, around the ${foods === 1 ? 'food' : `${foods} foods`} you have`;
}
