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

const MAX_OPTIONS = 12;
const MAX_FETCHES = 20;
const TOP_UP_BELOW = 4;
const PAGE_TIMEOUT_MS = 6000;
/** Fewer recipes than this from the first page of web results: read the next page too. */
const SEARCH_AGAIN_BELOW = 6;
/** Results asked of the web search per call (its most). */
const HITS = 20;
/** Pages read from any one open-web host per search, so one blog cannot fill the results. */
const PER_OPEN_HOST = 2;
/** An open-web recipe must be a real recipe: this many ingredients and at least one step. */
const OPEN_MIN_INGREDIENTS = 3;

/** Why a page gave no card. Only the site and this reason are ever logged. */
type Drop = 'unreadable' | 'no recipe card' | 'no photo' | 'too thin' | 'bad link';

async function toOption(
  hit: { url: string; title: string },
  siteName: string,
  open: boolean,
): Promise<RecipeOption | Drop> {
  // Never requests spoonacular.com, not even on a redirect hop: that page is dropped (blocked_host).
  let html: string;
  try {
    ({ html } = await fetchRecipePageAt(hit.url, { timeoutMs: PAGE_TIMEOUT_MS }));
  } catch {
    return 'unreadable';
  }
  const recipe = extractRecipeJsonLd(html, hit.url);
  if (!recipe) return 'no recipe card';
  if (!recipe.image) return 'no photo';
  if (open && (recipe.ingredients.length < OPEN_MIN_INGREDIENTS || recipe.steps.length === 0)) return 'too thin';
  const option = clampOption({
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
  return option ?? 'bad link';
}

type Candidate = { hit: { url: string; title: string }; site: string; open: boolean; host: string };

/** The pages worth reading from some search hits: trusted sites first, in the search's order; then the open web
 *  (never a blocked host, at most two per host, none already read). */
function candidatesOf(hits: { url: string; title: string }[], seen: Set<string>): Candidate[] {
  const trusted: Candidate[] = [];
  const open: Candidate[] = [];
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
    if (seen.has(hit.url)) continue;
    const bare = host.replace(/^www\./, '');
    const site = siteForHost(host);
    if (site) {
      trusted.push({ hit, site: site.name, open: false, host: bare });
      continue;
    }
    if (isBlockedHost(host)) continue;
    const n = perHost.get(bare) ?? 0;
    if (n >= PER_OPEN_HOST) continue;
    perHost.set(bare, n + 1);
    open.push({ hit, site: bare, open: true, host: bare });
  }
  return [...trusted, ...open].slice(0, MAX_FETCHES);
}

/** Filled in by searchSites: whether the web has more results, and why pages gave no card ("host: reason" → count). */
export interface SearchReport {
  more: boolean;
  drops: Record<string, number>;
}

/**
 * Recipe cards from the web. `page` 0 is the first search; each "Show more" asks for the next page. A page reads the
 * web's results two pages at a time when the first gives fewer than 6 recipes. Up to 12 cards, from up to 20 pages
 * read per web page of results.
 */
export async function searchSites(query: string, meter?: SearchMeter, page = 0, report?: SearchReport): Promise<RecipeOption[]> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) {
    const all = fakeSiteOptions(query);
    if (report) report.more = false;
    return page === 0 ? all.slice(0, MAX_OPTIONS) : [];
  }
  const web = await getWebSearch();
  const options: RecipeOption[] = [];
  const seen = new Set<string>();
  let more = false;
  for (const offset of [page * 2, page * 2 + 1]) {
    if (offset === page * 2 + 1 && options.length >= SEARCH_AGAIN_BELOW) break;
    const hits = await web.search(`${query} recipe`, HITS, meter, offset);
    more = hits.length >= HITS;
    const candidates = candidatesOf(hits, seen);
    for (const c of candidates) seen.add(c.hit.url);
    const settled = await Promise.allSettled(candidates.map((c) => toOption(c.hit, c.site, c.open)));
    settled.forEach((r, i) => {
      const value = r.status === 'fulfilled' ? r.value : 'unreadable';
      if (typeof value === 'string') {
        if (report) {
          const key = `${candidates[i].host}: ${value}`;
          report.drops[key] = (report.drops[key] ?? 0) + 1;
        }
      } else if (!options.some((o) => o.url === value.url)) {
        options.push(value);
      }
    });
    if (!more) break;
  }
  if (report) report.more = more;
  return options.slice(0, MAX_OPTIONS);
}

export interface SearchResult {
  options: RecipeOption[];
  source: RecipeSource;
  /** Sites found nothing, so these are all Spoonacular's. */
  fellBack: boolean;
  /** Sites found a few; Spoonacular's fill the rest. */
  toppedUp: boolean;
  /** The web has more results: "Show more" can ask for the next page. */
  more?: boolean;
  /** Why pages gave no card, "host: reason" → count (logged by the route; holds no query and nothing personal). */
  drops?: Record<string, number>;
}

async function searchUnsorted(query: string, source: RecipeSource = 'sites', meter?: SearchMeter, page = 0): Promise<SearchResult> {
  if (source === 'spoonacular') {
    return { options: await searchSpoonacular(query, meter), source, fellBack: false, toppedUp: false };
  }
  const report: SearchReport = { more: false, drops: {} };
  const options = await searchSites(query, meter, page, report);
  const seen = { more: report.more, drops: report.drops };
  // Spoonacular only ever fills in on the first page: "Show more" is the web's next results.
  if (page > 0 || options.length >= TOP_UP_BELOW || !process.env.SPOONACULAR_API_KEY) {
    return { options, source, fellBack: false, toppedUp: false, ...seen };
  }
  if (options.length === 0) {
    return { options: await searchSpoonacular(query, meter), source: 'spoonacular', fellBack: true, toppedUp: false, drops: seen.drops };
  }
  try {
    const have = new Set(options.map((o) => o.url));
    const extra = (await searchSpoonacular(query, meter)).filter((o) => !have.has(o.url));
    return { options: [...options, ...extra].slice(0, MAX_OPTIONS), source, fellBack: false, toppedUp: extra.length > 0, ...seen };
  } catch {
    return { options, source, fellBack: false, toppedUp: false, ...seen };
  }
}

/** Searches, then puts the most loved recipes first (both sources, both screens). */
export async function searchRecipes(
  query: string, source: RecipeSource = 'sites', meter?: SearchMeter, page = 0,
): Promise<SearchResult> {
  const result = await searchUnsorted(query, source, meter, page);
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
