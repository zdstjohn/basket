import { fakeOn } from '@/lib/fake';
import type { Taste } from '@/lib/domain/tastes';
import type { IngredientLine } from '@/lib/domain/types';

export type RecipeSource = 'sites' | 'spoonacular';

export interface SearchHit {
  url: string;
  title: string;
}

/**
 * Counts the paid requests a search sent (Brave, Spoonacular). Routes bill it in `finally`, so a failure
 * after the provider answered still costs, and so does every Spoonacular request: it has a shared daily quota.
 */
export interface SearchMeter {
  braveCalls: number;
  spoonacularCalls: number;
}

export interface WebSearchProvider {
  /** `meter`, when given, counts each request sent (also one that then failed: it was still billed). */
  /** `offset` is the page of results (0 the first), each `count` long. */
  search(query: string, count: number, meter?: SearchMeter, offset?: number): Promise<SearchHit[]>;
}

export interface RecipeOption {
  source: RecipeSource;
  url: string;
  site: string;
  title: string;
  image: string;
  rating: number | null;
  ratingCount: number | null;
  /** Spoonacular's aggregateLikes; null for the big sites. */
  likes: number | null;
  totalMinutes: number | null;
  servings: number | null;
  ingredients: string[];
  structured: IngredientLine[] | null;
  /**
   * The cooking steps, for the saved meal only: never logged, cached or put in a prompt. [] when none. The phone's
   * draft keeps them for the day (Add a meal's draft, and Plan my week's), so the meal saved from it has them.
   */
  steps: string[];
  /** The kind of cooking it was found for, when the household picked some. */
  taste?: Taste;
  /** The craving it was found for, in the household's words. */
  craving?: string;
}

/** Spoonacular's daily points are used up (HTTP 402). */
export class SourceLimitError extends Error {
  constructor() {
    super('source_limit');
    this.name = 'SourceLimitError';
  }
}

/** The web search provider: the fixture one under RECIPE_SEARCH_FAKE=1, otherwise Brave. */
export async function getWebSearch(): Promise<WebSearchProvider> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) {
    const { fakeWebSearch } = await import('./fake');
    return fakeWebSearch;
  }
  const { braveSearch } = await import('./brave');
  return braveSearch;
}
