// Every sentence of Plan my week's fridge photo.
import type { Failure } from '@/components/add-meal/api';

export const FRIDGE_COPY = {
  take: 'Take a photo of your fridge',
  another: 'Take another photo',
  takeNote: 'We’ll fill in the food we see, and you check it. The photo isn’t kept.',
  orType: 'Or type it in',
  alt: 'Your photo',
  looking: 'Looking in your fridge…',
  lookingNote: 'This takes a few seconds.',
  cancel: 'Cancel',
  close: 'Close the photo',
  checkNote: 'Tap a food to change it, or × to take it off. Drinks and sauces are left out.',
  unsureHead: 'Not sure about these',
  neither: 'Neither',
  no: 'No',
  yes: 'Yes',
  add: 'Add a food',
  anotherShort: 'Another photo',
  noneTitle: 'We couldn’t make out any food',
  noneNote: 'Open the door wide, turn on a light, and stand back so every shelf is in the photo.',
  oldTitle: 'Nothing new in this photo',
  oldNote: 'Everything we saw is already on your list.',
  nothingMore: 'We didn’t see any more food in that photo.',
  failTitle: 'That didn’t work',
  tryAnother: 'Try another photo',
  typeInstead: 'Type it in instead',
  badPhoto: 'We couldn’t use that photo. Try another one.',
  pickOne: 'Add a food, or close the photo.',
  whatIsIt: 'What is it?',
  couldBe: 'It could be',
  save: 'Save',
  takeOff: 'Take it off',
  empty: 'Type a food first.',
  tooLong: 'That’s a long one. Try a shorter name.',
} as const;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number): string => `${n} ${n === 1 ? 'food' : 'foods'}`;

export const foundTitle = (n: number): string => (n === 0 ? 'Is any of this right?' : `We found ${count(n)}`);
export const confirmLabel = (n: number): string => (n === 0 ? 'Use these foods' : n === 1 ? 'Use this food' : `Use these ${n} foods`);

/** "Peppers or tomatoes?" · "Peppers, tomatoes or radishes?" · "Yogurt?" */
export function askLine(names: string[]): string {
  const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
  return `${cap(list)}?`;
}
export const choiceLabel = cap;
export const notThis = (food: string): string => `Not ${food}?`;

/** Over the main button when the week cannot hold them all. */
export const tooMany = (over: number, room: number): string =>
  `There’s room for ${count(room)}. Take ${over} off to go on.`;

/** Why the photo was not read, in place of the recipe words. */
export const FRIDGE_FAILURE: Record<Failure, string> = {
  unauthorized: 'Signing you in again…',
  cap: 'This month’s photo help is used up. You can still type your foods in.',
  source_limit: 'Something went wrong. Try again.',
  slow: 'Too many tries just now. Wait a minute and try again.',
  busy: 'Lots of people are using this right now. Try again in an hour.',
  unreadable: 'We couldn’t read that photo. Try another one.',
  other: 'Something went wrong. Check your connection and try again.',
};
