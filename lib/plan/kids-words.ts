// Every sentence of the kids' pick. `who` is a person's label: their name, with their age when two share it.
export const KIDS_COPY = {
  title: 'Who’s picking a dinner?',
  sub: 'Hand over the phone. Each kid picks one dinner from three photos, and it goes into your week.',
  skip: 'Someone sitting this week out? Skip their turn.',
  full: 'That’s a pick for every night they fit. Turn on another night to add one.',
  change: 'Change',
  again: 'Pick again',
  done: 'Done',
  finding: 'Finding more dinners…',
  none: 'We couldn’t find dinners with photos just now.',
  noneOffline: 'You’re offline. We need a connection to find dinners with photos.',
  lookAgain: 'Look again',
} as const;

const COUNT = ['', '', 'two', 'three', 'four', 'five', 'six', 'seven'];
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const possessive = (who: string): string => `${who}’s`;
export const turnOf = (who: string): string => `${possessive(who)} turn`;
export const pickOf = (who: string): string => `${possessive(who)} pick`;
export const turnTitle = (who: string): string => `${who}, pick a dinner`;
export const pickedLine = (who: string): string => `${who} picked`;
export const ageLine = (age: number): string => `${age} years old`;

/** The question once every kid has picked. */
export const allPicked = (kids: string[]): { title: string; sub: string } => ({
  title: kids.length === 1 ? `${kids[0]} has picked` : 'The kids have picked',
  sub: kids.length === 1 ? 'It goes into your week.' : kids.length === 2 ? 'Both go into your week.' : `All ${COUNT[kids.length] ?? kids.length} go into your week.`,
});

/** Over the draft: "All three kids’ picks are in." Null with none. */
export function picksIn(who: string[], kids: number): string | null {
  const n = who.length;
  if (n === 0) return null;
  if (n === 1) return `${pickOf(who[0])} is in.`;
  const count = COUNT[n] ?? String(n);
  return `${n < kids ? capital(count) : n === 2 ? 'Both' : `All ${count}`} kids’ picks are in.`;
}
