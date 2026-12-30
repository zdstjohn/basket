import { findFlags, type Flag } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';

/**
 * The allergies a list row raises, read from the food's name and from the store product's own name: the dinner may
 * say "bread" while the shelf holds "Walnut Bread". `sure` leaves out the "often has" ones, for places with one line.
 */
export function productFlags(names: (string | null | undefined)[], people: readonly Person[], opts: { sure?: boolean } = {}): Flag[] {
  if (!people.some((p) => (p.allergies ?? []).length > 0)) return [];
  const said = names.filter((n): n is string => !!n);
  return findFlags(said, [...people]).filter((f) => f.kind === 'allergy' && !(opts.sure && f.often));
}
