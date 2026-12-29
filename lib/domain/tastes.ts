// The kinds of cooking a household can say it likes, for Plan my week's new recipes. Finer than `Cuisine` (variety.ts),
// which only tells two neighboring dinners apart. Pure.

export type Taste =
  | 'italian' | 'mexican' | 'american' | 'thai' | 'indian' | 'chinese' | 'japanese' | 'greek' | 'korean'
  | 'middle_eastern' | 'vietnamese' | 'french' | 'spanish' | 'cajun' | 'southern';

/** Every taste with the name shown for it, in the order they are offered. */
export const TASTE_LABEL: Record<Taste, string> = {
  italian: 'Italian', mexican: 'Mexican', american: 'American', thai: 'Thai', indian: 'Indian', chinese: 'Chinese',
  japanese: 'Japanese', greek: 'Greek', korean: 'Korean', middle_eastern: 'Middle Eastern', vietnamese: 'Vietnamese',
  french: 'French', spanish: 'Spanish', cajun: 'Cajun', southern: 'Southern',
};

export const TASTES = Object.keys(TASTE_LABEL) as [Taste, ...Taste[]];

export interface TasteShare { taste: Taste; want: number }

/**
 * How many of `want` dinners each taste gives, as evenly as they divide. With more tastes than dinners only `want` of
 * them take part; `turn` (the week's number) moves the start along, so the others get their week too.
 */
export function shareOut(tastes: Taste[], want: number, turn = 0): TasteShare[] {
  const all = [...new Set(tastes)];
  if (all.length === 0 || want <= 0) return [];
  const from = ((turn % all.length) + all.length) % all.length;
  const picked = [...all.slice(from), ...all.slice(0, from)].slice(0, want);
  return picked.map((taste, i) => ({ taste, want: Math.floor(want / picked.length) + (i < want % picked.length ? 1 : 0) }));
}

/** One from each list in turn until all are empty: Italian, Thai, Mexican, Italian, Thai, … */
export function takeTurns<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => (i < l.length ? [l[i]] : []))).flat();
}
