import 'server-only';
import { fakeOn } from '@/lib/fake';
import { fetchRecipePageAt, ImportError } from '../import-url';
import { extractRecipeJsonLd, whyNoRecipeCard, type NoCardReason } from '../jsonld';
import { givesNothing, isBlockedHost, siteForHost } from '../sites';
import { sortByLoved } from './loved';
import { clampOption } from './clamp';
import { settleEarly } from './early';
import { fakeSiteOptions } from './fake';
import { optionQuick } from './quick';
import { getWebSearch, type RecipeOption, type SearchMeter } from './provider';
import { searchSpoonacularPage, SPOON_PER_PAGE } from './spoonacular';

export type { RecipeOption, RecipeSource } from './provider';

const MAX_OPTIONS = 12;
const MAX_FETCHES = 20;
const PAGE_TIMEOUT_MS = 6000;
/** After this long, a search with at least one card stops waiting for slower pages. */
const SOFT_WAIT_MS = 2500;
/** Fewer recipes than this from the first page of web results: read the next page too. */
const SEARCH_AGAIN_BELOW = 6;
/** Results asked of the web search per call (its most). */
const HITS = 20;
/** Pages read from any one open-web host per search, so one blog cannot fill the results. */
const PER_OPEN_HOST = 2;
/** An open-web recipe must be a real recipe: this many ingredients and at least one step. */
const OPEN_MIN_INGREDIENTS = 3;

/** Why a page gave no card. Only the site and this reason are ever logged. */
type Drop =
  | 'unreadable'
  | `unreadable (${string})`
  | `no recipe card (${NoCardReason})`
  | 'no photo'
  | 'too thin'
  | 'bad link'
  | 'skipped (blocks servers)'
  | 'skipped (no recipe cards)';

/** Why a page could not be read: its HTTP status, or the reader's code (too_large, timeout, ...). Never a message. */
function unreadable(e: unknown): Drop {
  if (!(e instanceof ImportError)) return 'unreadable';
  return `unreadable (${e.status ? `http ${e.status}` : e.code})`;
}

async function toOption(
  hit: { url: string; title: string },
  siteName: string,
  open: boolean,
): Promise<RecipeOption | Drop> {
  // Never requests spoonacular.com, not even on a redirect hop: that page is dropped (blocked_host).
  let html: string;
  try {
    ({ html } = await fetchRecipePageAt(hit.url, { timeoutMs: PAGE_TIMEOUT_MS }));
  } catch (e) {
    return unreadable(e);
  }
  const recipe = extractRecipeJsonLd(html, hit.url);
  if (!recipe) return `no recipe card (${whyNoRecipeCard(html)})`;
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
 *  (never a blocked host, at most two per host, none already read). A site that gives a server nothing is never read
 *  and takes no slot; each one is counted in `skipped` by host and why. */
function candidatesOf(hits: { url: string; title: string }[], seen: Set<string>, skipped?: Map<string, number>): Candidate[] {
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
    const why = givesNothing(host);
    if (why) {
      const key = `${bare}: skipped (${why})`;
      skipped?.set(key, (skipped.get(key) ?? 0) + 1);
      continue;
    }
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
    const skipped = new Map<string, number>();
    const candidates = candidatesOf(hits, seen, skipped);
    if (report) {
      for (const [key, n] of skipped) {
        report.drops[key] = (report.drops[key] ?? 0) + n;
      }
    }
    for (const c of candidates) seen.add(c.hit.url);
    // Stop waiting once 12 cards are in, or after 2.5 s with at least one card (Dec 18 speed pass).
    const settled = await settleEarly(
      candidates.map((c) => toOption(c.hit, c.site, c.open)),
      (v) => typeof v !== 'string',
      { enough: MAX_OPTIONS - options.length, softMs: SOFT_WAIT_MS, have: options.length },
    );
    settled.forEach((r, i) => {
      const value = r.status === 'fulfilled' ? r.value : r.status === 'pending' ? 'not waited for' : 'unreadable';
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

/** Pages read for one dish: enough for one to be unreadable and one to hold an allergen. */
const DISH_READS = 3;
/** A dish for a quick night waits this long for a page that is quick, once another will do. */
const QUICK_WAIT_MS = 1500;

/**
 * One dish by its name, for Plan my week when the page Spoonacular gave cannot be read: one web search, then its first
 * few pages, as a typed search reads them. The first card in that passes `ok`, so one slow page holds nothing up; with
 * `quick`, a quick one when it comes soon enough. Null when there is none. Only the dish's name is sent.
 */
export async function findDish(
  title: string,
  opts: { ok: (o: RecipeOption) => boolean; quick?: boolean; meter?: SearchMeter; drops?: Record<string, number> },
): Promise<RecipeOption | null> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return null; // the fixtures' own pages always read
  const web = await getWebSearch();
  const candidates = candidatesOf(await web.search(`${title} recipe`, HITS, opts.meter), new Set()).slice(0, DISH_READS);
  const pages = candidates.map(async (c) => {
    const card = await toOption(c.hit, c.site, c.open);
    if (typeof card === 'string' && opts.drops) opts.drops[`${c.host}: ${card}`] = (opts.drops[`${c.host}: ${card}`] ?? 0) + 1;
    return card;
  });
  const good = (card: RecipeOption | Drop): card is RecipeOption => typeof card !== 'string' && opts.ok(card);
  /** The first card in that will do. */
  const first = async (will: (card: RecipeOption | Drop) => card is RecipeOption): Promise<RecipeOption | null> => {
    for (const c of await settleEarly(pages, will, { enough: 1, softMs: 0, have: 0 })) {
      if (c.status === 'fulfilled' && will(c.value)) return c.value;
    }
    return null;
  };
  if (opts.quick) {
    const isQuick = (card: RecipeOption | Drop): card is RecipeOption => good(card) && optionQuick(card) !== null;
    const wait = new Promise<null>((r) => { setTimeout(() => r(null), QUICK_WAIT_MS); });
    const quick = await Promise.race([first(isQuick), wait]);
    if (quick) return quick;
  }
  return first(good);
}

export interface SearchResult {
  options: RecipeOption[];
  /** The web or Spoonacular has more: "Show more" can ask for the next page. */
  more?: boolean;
  /** Why pages gave no card, "host: reason" → count (logged by the route; holds no query and nothing personal). */
  drops?: Record<string, number>;
}

/**
 * The address a recipe page is known by, so one page found by both the web and Spoonacular shows once: no www,
 * no trailing slash, no query or fragment, lower-case host.
 */
export function recipeKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

/**
 * One pool (owner asked Dec 15): every search asks the web and Spoonacular together and ranks all of it as one list.
 * Page `page` is the web's page and Spoonacular's next 8. Either one failing leaves the other's results; only both
 * failing fails the search, with the web's error. A Spoonacular key that is unset leaves the web alone.
 */
async function searchPool(query: string, meter?: SearchMeter, page = 0): Promise<SearchResult> {
  const report: SearchReport = { more: false, drops: {} };
  const useSpoon = !!process.env.SPOONACULAR_API_KEY || fakeOn('RECIPE_SEARCH_FAKE');
  const [web, spoon] = await Promise.allSettled([
    searchSites(query, meter, page, report),
    useSpoon ? searchSpoonacularPage(query, meter, page * SPOON_PER_PAGE) : Promise.resolve({ options: [], more: false }),
  ]);
  if (web.status === 'rejected' && (spoon.status === 'rejected' || !useSpoon)) throw web.reason;
  const fromWeb = web.status === 'fulfilled' ? web.value : [];
  const fromSpoon = spoon.status === 'fulfilled' ? spoon.value.options : [];
  const seen = new Set<string>();
  const options: RecipeOption[] = [];
  for (const o of [...fromWeb, ...fromSpoon]) {
    const key = recipeKey(o.url);
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(o);
  }
  const more = (web.status === 'fulfilled' && report.more) || (spoon.status === 'fulfilled' && spoon.value.more);
  return { options, more, drops: report.drops };
}

/** Searches the one pool, then puts the most loved recipes first (both screens). */
export async function searchRecipes(query: string, meter?: SearchMeter, page = 0): Promise<SearchResult> {
  const result = await searchPool(query, meter, page);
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
