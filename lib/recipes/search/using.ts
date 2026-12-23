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
