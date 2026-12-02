// Words for the usual breakfasts and lunchboxes. Task 4 adds the rest.
import type { Basic } from '@/lib/domain/basics';
import { personLabel } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';

/** Where a list line came from: "Breakfasts", "Son’s lunchbox", "Daughter (4)’s lunchbox". */
export function sourceName(basic: Basic, person: Person | null, people: Person[]): string {
  if (basic.slot === 'breakfast') return 'Breakfasts';
  return person ? `${personLabel(person, people)}’s lunchbox` : 'Lunchbox';
}
