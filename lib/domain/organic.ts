import { storeFoodName } from './food-match';
import type { Candidate } from './packages';
import type { Role } from './types';

/** The kinds of food "Prefer organic" applies to: produce, dairy and eggs, meat, fish, and beans and tofu. */
export const ORGANIC_ROLES: ReadonlySet<Role> = new Set<Role>(['produce', 'dairy', 'meat', 'fish', 'veg_protein']);

const ORGANIC = /\borganic\b/i;

/** The product's name or brand has the word "organic" in it. */
export const isOrganic = (c: Pick<Candidate, 'name' | 'brand'>): boolean => ORGANIC.test(c.name) || ORGANIC.test(c.brand ?? '');

/** The Fred Meyer search wording that looks for the organic kind of a food first. */
export const organicTerm = (name: string): string => `organic ${name}`;

/**
 * The wording a food is searched with: the household's own words as they are, else the organic wording when
 * the food is searched organic-first, else the food's name as stores say it.
 */
export const searchTermFor = (canonical: string, ownTerm: string | null | undefined, organic: boolean): string =>
  ownTerm || (organic ? organicTerm(storeFoodName(canonical)) : storeFoodName(canonical));

/**
 * A saved search answers the wording the food is searched with now. A fallback row (organic-first found no
 * organic, so it holds the plain search's products) answers only the organic-first wording: never the household's
 * own words, even when those are "organic <food>".
 */
export const answersWording = (
  row: { term: string; organicFallback?: boolean },
  canonical: string,
  ownTerm: string | null | undefined,
  organic: boolean,
): boolean => row.term === searchTermFor(canonical, ownTerm, organic) && (!row.organicFallback || (!ownTerm && organic));
