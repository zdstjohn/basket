// Spoonacular's idea of "uses this food" is loose, so its leads are counted again with Basket's own matching.
import { usesFoods } from '@/lib/use-up/match';
import type { Lead } from './spoonacular';

/** The leads that use at least one of `foods`, most used first; ties keep the order given. */
export function leadsUsing(leads: Lead[], foods: string[]): Lead[] {
  return leads
    .map((lead) => ({ lead, n: usesFoods(lead.ingredients, foods).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.lead);
}

/** One from each in turn, the first list first, with what is left of the longer one after. */
export function alternate(a: Lead[], b: Lead[]): Lead[] {
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter((l): l is Lead => l !== undefined);
}

const QUICK_MINUTES = 30;

/** Spoonacular's time says it is quick. Only a hint for what to read first: the page's own time is the one kept. */
export const looksQuick = (l: Lead): boolean => l.minutes != null && l.minutes <= QUICK_MINUTES;

/** The first `n` leads that look quick come first, so quick nights have something to take; the rest keep their order. */
export function quickFirst(leads: Lead[], n: number): Lead[] {
  if (n <= 0) return leads;
  const quick = leads.filter(looksQuick).slice(0, n);
  return [...quick, ...leads.filter((l) => !quick.includes(l))];
}
