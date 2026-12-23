import 'server-only';
import { fakeOn } from '@/lib/fake';
import { findFlags } from '@/lib/domain/flags';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { fetchRecipePageAt } from '../import-url';
import { extractRecipeJsonLd, type ExtractedRecipe } from '../jsonld';
import { siteForHost } from '../sites';
import { httpUrl, isSpoonacularUrl } from '../url';
import { clampOption } from './clamp';
import { fakeOwnPage } from './fake';
import type { RecipeOption } from './provider';
import type { Lead } from './spoonacular';

/** A recipe read from its own page, and the address the page was finally read at (after redirects). */
export interface OwnPage {
  recipe: ExtractedRecipe;
  finalUrl: string;
}

const PAGE_TIMEOUT_MS = 5000;
// Up to three recipes: four reads, two at a time. More (a week with few dinners of its own): four spare reads, four at a time.
const FEW = 3;
const maxReads = (want: number): number => (want <= FEW ? 4 : want + 4);
const atOnce = (want: number): number => (want <= FEW ? 2 : 4);
const MIN_INGREDIENTS = 3;

/** Reads a recipe from its own page, as a "Big sites" card does; null when it cannot be read or holds no recipe. */
export async function readOwnPage(url: string): Promise<OwnPage | null> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeOwnPage(url);
  // spoonacular.com is never requested: not as the address given (here), nor on a redirect hop (fetchRecipePageAt
  // refuses it with blocked_host, which the catch below turns into null).
  if (isSpoonacularUrl(url)) return null;
  try {
    const { html, finalUrl } = await fetchRecipePageAt(url, { timeoutMs: PAGE_TIMEOUT_MS });
    const recipe = extractRecipeJsonLd(html, finalUrl);
    return recipe ? { recipe, finalUrl } : null;
  } catch {
    return null;
  }
}

/** The lines and the recipe's names: a dish named "Pecan chicken" is checked by its name too. */
const hasAllergy = (ingredients: string[], people: Person[]): boolean =>
  findFlags(ingredients, people).some((f) => f.kind === 'allergy');

/** The option for a page that passed every check, or null when it has no usable link or picture. */
function toOption(lead: Lead, page: OwnPage): RecipeOption | null {
  let host: string;
  try {
    host = new URL(page.finalUrl).hostname;
  } catch {
    return null;
  }
  return clampOption({
    source: 'sites',
    url: page.finalUrl,
    site: siteForHost(host)?.name ?? host.replace(/^www\./, ''),
    title: lead.title,
    image: lead.image || page.recipe.image || '',
    rating: page.recipe.rating,
    ratingCount: page.recipe.ratingCount,
    likes: null,
    totalMinutes: page.recipe.totalMinutes,
    servings: page.recipe.servings,
    ingredients: page.recipe.ingredients,
    structured: null,
    steps: page.recipe.steps,
  });
}

/**
 * New recipes for Plan my week: Spoonacular's leads, each read from its own page. A lead is dropped when it
 * is already saved, is not http(s), or its Spoonacular strings hold an allergen; a page is dropped when it
 * has no recipe or under three ingredients, ends on spoonacular.com or on a saved recipe, or its own
 * ingredients hold an allergen. Pages are read in order, a few at a time and never many more than wanted, until `want + 1`
 * options (one spare for Try another). Every fact comes from the page; the lead gives only title and image.
 */
export async function discoverNew(opts: {
  leads: Lead[];
  people: Person[];
  savedUrls: Set<string>;
  want: number;
  read?: (url: string) => Promise<OwnPage | null>;
}): Promise<RecipeOption[]> {
  const { people, savedUrls, want } = opts;
  const read = opts.read ?? readOwnPage;
  const goal = want + 1;
  const most = maxReads(want);
  const seen = new Set(savedUrls);

  const queue = opts.leads.filter((lead) => {
    const url = httpUrl(lead.url);
    if (!url || isSpoonacularUrl(url)) return false;
    const key = urlKey(url);
    if (seen.has(key)) return false;
    if (hasAllergy([...lead.ingredients, lead.title], people)) return false;
    seen.add(key);
    return true;
  });

  const options: RecipeOption[] = [];
  const offered = new Set<string>();
  let reads = 0;
  while (options.length < goal && reads < most && queue.length > 0) {
    const batch = queue.splice(0, Math.min(atOnce(want), most - reads));
    reads += batch.length;
    const pages = await Promise.all(batch.map((lead) => read(lead.url).catch(() => null)));
    batch.forEach((lead, i) => {
      const page = pages[i];
      if (options.length >= goal || !page || page.recipe.ingredients.length < MIN_INGREDIENTS) return;
      const finalUrl = httpUrl(page.finalUrl);
      if (!finalUrl || isSpoonacularUrl(finalUrl)) return;
      const key = urlKey(finalUrl);
      if (savedUrls.has(key) || offered.has(key)) return;
      if (hasAllergy([...page.recipe.ingredients, lead.title, page.recipe.name], people)) return;
      const option = toOption(lead, { ...page, finalUrl });
      if (!option) return;
      offered.add(key);
      options.push(option);
    });
  }
  return options;
}
