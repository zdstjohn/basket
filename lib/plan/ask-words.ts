// Every sentence of Plan my week's questions.
import { TASTE_LABEL, type Taste } from '@/lib/domain/tastes';
import type { Day } from '@/lib/domain/weeks';
import { dayName } from '@/lib/week/format';

export const ASK_COPY = {
  likesTitle: 'What do you like?',
  likesSub: 'Pick as many as you like. You’ll get a new recipe for every night you cook.',
  cuisines: 'Cuisines',
  craveHead: 'Craving anything?',
  craveLabel: 'Add a craving',
  craveHint: 'soup, pasta, salmon',
  craveFull: 'That’s three, which is plenty for one week.',
  avoidHead: 'Not this week',
  avoidLabel: 'Leave out',
  avoidAdd: 'Add to leave out',
  avoidHint: 'a food or a dish',
  avoidFull: 'That’s as many as we can leave out at once.',
  likesNote: 'We’ll remember your cuisines next time. Allergies are always checked.',
  noLikes: 'Nothing picked, so we’ll plan the way you usually eat.',
  credits: 'Photo credits',
  foodsTitle: 'What do you have?',
  foodsSub: 'Your week is planned around these, and they stay off the shopping list.',
  addLabel: 'Add foods',
  addHint: 'chicken, spinach, rice',
  add: 'Add',
  tooLong: 'That’s a long one. Put a comma between foods.',
  recent: 'From your recent lists',
  nightsTitle: 'Which nights are you cooking?',
  quickNote: 'Quick means 30 minutes or less, a slow cooker, or made ahead.',
  busyNote: 'Your quick nights are already marked.',
  allOff: 'Every night is off. Pick one to cook.',
  more: 'More options',
  moreAbout: 'Shopping and new recipes',
  moreKids: 'Shopping, new recipes, kids’ picks',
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

/** With every dinner a new one, no favorite comes first. */
export const normalDetail = (budget: string, every = false): string => (every ? `Within your ${budget}` : `Family favorites first, within your ${budget}`);

export const alreadyLine = (days: Day[]): string | null =>
  days.length === 0 ? null : `${joinAnd(days.map(dayName))} already ${days.length === 1 ? 'has a dinner' : 'have dinners'}.`;

/** Over the last button: "6 dinners, around the 6 foods you have". */
export function sumLine(cooking: number, foods: number): string {
  const dinners = `${cooking} ${cooking === 1 ? 'dinner' : 'dinners'}`;
  if (foods === 0) return dinners;
  return `${dinners}, around the ${foods === 1 ? 'food' : `${foods} foods`} you have`;
}

/** After the dinners: ", 1 picked by Maya". Empty with none. */
export const pickedBy = (who: string[]): string => (who.length === 0 ? '' : `, ${who.length} picked by ${joinAnd(who)}`);

/** "Italian, Mexican, Thai and Indian"; past five, the first four and how many more. */
export const tasteNames = (tastes: Taste[]): string => {
  const names = tastes.map((t) => TASTE_LABEL[t]);
  return joinAnd(names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more`] : names);
};

/** Under the count when every night gets one. `others`: the kids picked dinners of the family's own for the rest. */
export function everyNote(cooking: number, tastes: Taste[], others = false): string {
  const nights = others ? (cooking === 1 ? 'One for the night the kids didn’t pick' : `One for each of the ${cooking} nights the kids didn’t pick`)
    : cooking === 1 ? 'One for the night you’re cooking' : `One for each of the ${cooking} nights you’re cooking`;
  if (tastes.length === 0) return `${nights}.`;
  return `${nights}, ${tastes.length === 1 ? 'all' : 'shared across'} ${tasteNames(tastes)}.`;
}

/** Over the last button when every night gets a new one: "7 new recipes, around the 3 foods you have"; `kept` are the kids' own picks. */
export function newSumLine(cooking: number, foods: number, kept = 0): string {
  const fresh = cooking - kept;
  const recipes = `${fresh} new ${fresh === 1 ? 'recipe' : 'recipes'}`;
  const picks = kept === 0 ? '' : ` and ${kept === 1 ? 'a kid’s pick' : `${kept} kids’ picks`}`;
  return sumLine(cooking, foods).replace(/^\d+ dinners?/, `${recipes}${picks}`);
}
