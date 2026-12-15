import 'server-only';
import { fakeOn } from '@/lib/fake';
import { fetchRecipePageAt } from '../import-url';
import { extractRecipeJsonLd } from '../jsonld';
import { isBlockedHost, siteForHost } from '../sites';
import { sortByLoved } from './loved';
import { clampOption } from './clamp';
import { fakeSiteOptions } from './fake';
import { getWebSearch, type RecipeOption, type RecipeSource, type SearchMeter } from './provider';
import { searchSpoonacular } from './spoonacular';

export type { RecipeOption, RecipeSource } from './provider';

const MAX_OPTIONS = 8;
const MAX_FETCHES = 12;
const TOP_UP_BELOW = 4;
const PAGE_TIMEOUT_MS = 5000;
/** Pages read from any one open-web host per search, so one blog cannot fill the results. */
const PER_OPEN_HOST = 2;
/** An open-web recipe must be a real recipe: this many ingredients and at least one step. */
const OPEN_MIN_INGREDIENTS = 3;

async function toOption(hit: { url: string; title: string }, siteName: string, open: boolean): Promise<RecipeOption | null> {
  // Never requests spoonacular.com, not even on a redirect hop: that page is dropped (blocked_host).
  const { html } = await fetchRecipePageAt(hit.url, { timeoutMs: PAGE_TIMEOUT_MS });
  const recipe = extractRecipeJsonLd(html, hit.url);
  if (!recipe || !recipe.image) return null;
  if (open && (recipe.ingredients.length < OPEN_MIN_INGREDIENTS || recipe.steps.length === 0)) return null;
  return clampOption({
    source: 'sites',
    url: hit.url,
    site: siteName,
    title: recipe.name || hit.title,
    image: recipe.image,
    rating: recipe.rating,
    ratingCount: recipe.ratingCount,
    likes: null,
    totalMinutes: recipe.totalMinutes,
    servings: recipe.servings,
    ingredients: recipe.ingredients,
    structured: null,
    steps: recipe.steps,
  });
}

export async function searchSites(query: string, meter?: SearchMeter): Promise<RecipeOption[]> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeSiteOptions(query).slice(0, MAX_OPTIONS);
  const hits = await (await getWebSearch()).search(`${query} recipe`, 20, meter);
  // The trusted sites first, in the search's order; then the open web (never a blocked host, at most two per host).
  const trusted: { hit: { url: string; title: string }; site: string; open: boolean }[] = [];
  const open: { hit: { url: string; title: string }; site: string; open: boolean }[] = [];
  const perHost = new Map<string, number>();
  for (const hit of hits) {
    let host: string;
    try {
      const u = new URL(hit.url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      host = u.hostname.toLowerCase();
    } catch {
      continue;
    }
    const site = siteForHost(host);
    if (site) {
      trusted.push({ hit, site: site.name, open: false });
      continue;
    }
    if (isBlockedHost(host)) continue;
    const bare = host.replace(/^www\./, '');
    const n = perHost.get(bare) ?? 0;
    if (n >= PER_OPEN_HOST) continue;
    perHost.set(bare, n + 1);
    open.push({ hit, site: bare, open: true });
  }
  const candidates = [...trusted, ...open].slice(0, MAX_FETCHES);
  const settled = await Promise.allSettled(candidates.map((c) => toOption(c.hit, c.site, c.open)));
  const options: RecipeOption[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) options.push(s.value);
  }
  return options.slice(0, MAX_OPTIONS);
}

export interface SearchResult {
  options: RecipeOption[];
  source: RecipeSource;
  /** Sites found nothing, so these are all Spoonacular's. */
  fellBack: boolean;
  /** Sites found a few; Spoonacular's fill the rest. */
  toppedUp: boolean;
}

async function searchUnsorted(query: string, source: RecipeSource = 'sites', meter?: SearchMeter): Promise<SearchResult> {
  if (source === 'spoonacular') {
    return { options: await searchSpoonacular(query, meter), source, fellBack: false, toppedUp: false };
  }
  const options = await searchSites(query, meter);
  if (options.length >= TOP_UP_BELOW || !process.env.SPOONACULAR_API_KEY) {
    return { options, source, fellBack: false, toppedUp: false };
  }
  if (options.length === 0) {
    return { options: await searchSpoonacular(query, meter), source: 'spoonacular', fellBack: true, toppedUp: false };
  }
  try {
    const have = new Set(options.map((o) => o.url));
    const extra = (await searchSpoonacular(query, meter)).filter((o) => !have.has(o.url));
    return { options: [...options, ...extra].slice(0, MAX_OPTIONS), source, fellBack: false, toppedUp: extra.length > 0 };
  } catch {
    return { options, source, fellBack: false, toppedUp: false };
  }
}

/** Searches, then puts the most loved recipes first (both sources, both screens). */
export async function searchRecipes(
  query: string, source: RecipeSource = 'sites', meter?: SearchMeter,
): Promise<SearchResult> {
  const result = await searchUnsorted(query, source, meter);
  // The trusted sites and Spoonacular first, most loved first; then the open web, most loved first.
  const isOpen = (o: RecipeOption) => {
    if (o.source !== 'sites') return false;
    try {
      return siteForHost(new URL(o.url).hostname) === null;
    } catch {
      return true;
    }
  };
  const options = [...sortByLoved(result.options.filter((o) => !isOpen(o))), ...sortByLoved(result.options.filter(isOpen))];
  return { ...result, options };
}
