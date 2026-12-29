import 'server-only';
import { fakeOn } from '@/lib/fake';
import { findFlags } from '@/lib/domain/flags';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { fetchRecipePageAt, ImportError } from '../import-url';
import { extractRecipeJsonLd, type ExtractedRecipe } from '../jsonld';
import { refusesServers, siteForHost } from '../sites';
import { httpUrl, isSpoonacularUrl } from '../url';
import { clampOption } from './clamp';
import { fakeOwnPage } from './fake';
import type { RecipeOption } from './provider';
import { knownDish } from './same-dish';
import { looksQuick } from './using';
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
/** Dishes looked up by name past the ones still wanted, for those the web has no readable page for either. */
const SPARE_LOOKUPS = 3;
/** Past this long, no second round of look-ups: the phone is waiting. */
const LOOKUP_AGAIN_MS = 15_000;

/** Why a page gave nothing, and whether its site turned the server away (so the site is not asked again just now). */
export type NotePage = (why: string, refused: boolean) => void;

/** Reads a recipe from its own page, as a "Big sites" card does; null when it cannot be read or holds no recipe. */
export async function readOwnPage(url: string, note?: NotePage): Promise<OwnPage | null> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeOwnPage(url);
  // spoonacular.com is never requested: not as the address given (here), nor on a redirect hop (fetchRecipePageAt
  // refuses it with blocked_host, which the catch below turns into null).
  if (isSpoonacularUrl(url)) return null;
  try {
    const { html, finalUrl } = await fetchRecipePageAt(url, { timeoutMs: PAGE_TIMEOUT_MS });
    const recipe = extractRecipeJsonLd(html, finalUrl);
    if (!recipe) note?.('no recipe card', false);
    return recipe ? { recipe, finalUrl } : null;
  } catch (e) {
    const status = e instanceof ImportError ? e.status : undefined;
    note?.(`unreadable (${status ? `http ${status}` : e instanceof ImportError ? e.code : 'other'})`, status === 403 || status === 429);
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

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** Finds a dish by its name somewhere else: the first recipe that passes `ok`, a quick one first when `quick`. */
export type LookUp = (title: string, opts: { ok: (o: RecipeOption) => boolean; quick: boolean }) => Promise<RecipeOption | null>;

/**
 * New recipes for Plan my week: Spoonacular's leads, each read from its own page. A lead is dropped when it
 * is already saved, is not http(s), or its Spoonacular strings hold an allergen; a page is dropped when it
 * has no recipe or under three ingredients, ends on spoonacular.com or on a saved recipe, or its own
 * ingredients hold an allergen. Pages are read in order, a few at a time and never many more than wanted, until `want + 1`
 * options (one spare for Try another). Every fact comes from the page; the lead gives only title and image.
 *
 * A site known to refuse servers is never read, and one that refuses now is not asked again. When that leaves too few,
 * `lookUp` finds the dishes not read by name elsewhere, in the leads' order: such a recipe is all its own page's, title
 * and image too, passes the same checks, and is never a dish the family has saved or this answer already holds.
 */
export async function discoverNew(opts: {
  leads: Lead[];
  people: Person[];
  savedUrls: Set<string>;
  want: number;
  read?: (url: string, note?: NotePage) => Promise<OwnPage | null>;
  lookUp?: LookUp;
  /** What the household left out this week, by a recipe's name and its lines. */
  leftOut?: (title: string, lines: string[]) => boolean;
  /** Filled in with why pages gave no recipe, "host: reason" → count. Nothing else is ever logged. */
  drops?: Record<string, number>;
}): Promise<RecipeOption[]> {
  const { people, savedUrls, want } = opts;
  const started = Date.now();
  const read = opts.read ?? readOwnPage;
  const goal = want + 1;
  const most = maxReads(want);
  const seen = new Set(savedUrls);
  const leftOut = opts.leftOut ?? (() => false);

  const leads = opts.leads.filter((lead) => {
    if (hasAllergy([...lead.ingredients, lead.title], people) || leftOut(lead.title, lead.ingredients)) return false;
    if (lead.url === '') return true; // no page to read: only its name is of use
    const url = httpUrl(lead.url);
    if (!url || isSpoonacularUrl(url)) return false;
    const key = urlKey(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const drop = (host: string, why: string): void => {
    if (opts.drops) opts.drops[`${host}: ${why}`] = (opts.drops[`${host}: ${why}`] ?? 0) + 1;
  };
  const refusing = new Set<string>();
  const options: RecipeOption[] = [];
  const offered = new Set<string>();
  /** Leads whose page was read and judged: taken, or dropped for good. The others may be looked up by name. */
  const judged = new Set<Lead>();

  const queue = leads.filter((lead) => {
    if (lead.url === '') return false;
    const host = hostOf(lead.url);
    if (!refusesServers(host)) return true;
    drop(host, 'skipped (blocks servers)');
    return false;
  });
  let reads = 0;
  while (options.length < goal && reads < most && queue.length > 0) {
    const batch: Lead[] = [];
    while (batch.length < Math.min(atOnce(want), most - reads) && queue.length > 0) {
      const lead = queue.shift() as Lead;
      if (!refusing.has(hostOf(lead.url))) batch.push(lead);
    }
    reads += batch.length;
    const pages = await Promise.all(batch.map((lead) => read(lead.url, (why, refused) => {
      const host = hostOf(lead.url);
      drop(host, why);
      if (refused) refusing.add(host);
    }).catch(() => null)));
    batch.forEach((lead, i) => {
      const page = pages[i];
      if (options.length >= goal || !page || page.recipe.ingredients.length < MIN_INGREDIENTS) return;
      const finalUrl = httpUrl(page.finalUrl);
      if (!finalUrl || isSpoonacularUrl(finalUrl)) return;
      judged.add(lead);
      const key = urlKey(finalUrl);
      if (savedUrls.has(key) || offered.has(key)) return;
      if (hasAllergy([...page.recipe.ingredients, lead.title, page.recipe.name], people)) return;
      if (leftOut(lead.title, page.recipe.ingredients)) return;
      const option = toOption(lead, { ...page, finalUrl });
      if (!option) return;
      offered.add(key);
      options.push(option);
    });
  }

  const { lookUp } = opts;
  if (!lookUp || options.length >= goal) return options;
  const isKnown = (title: string): boolean => knownDish(title, options.map((o) => o.title), savedUrls);
  const ok = (o: RecipeOption): boolean => {
    const key = urlKey(o.url);
    return !isSpoonacularUrl(o.url) && !savedUrls.has(key) && !offered.has(key) && !isKnown(o.title)
      && o.ingredients.length >= MIN_INGREDIENTS && !hasAllergy([...o.ingredients, o.title], people) && !leftOut(o.title, o.ingredients);
  };
  const names = leads.filter((lead) => !judged.has(lead));
  let left = goal - options.length + SPARE_LOOKUPS;
  for (let round = 0; options.length < goal && left > 0 && names.length > 0; round++) {
    if (round > 0 && Date.now() - started > LOOKUP_AGAIN_MS) break;
    const batch: Lead[] = [];
    while (batch.length < Math.min(goal - options.length, left) && names.length > 0) {
      const lead = names.shift() as Lead;
      if (!isKnown(lead.title) && !knownDish(lead.title, batch.map((b) => b.title), new Set())) batch.push(lead);
    }
    left -= batch.length;
    const found = await Promise.all(batch.map((lead) => lookUp(lead.title, { ok, quick: looksQuick(lead) }).catch((e: unknown) => {
      drop('web search', e instanceof Error ? e.message : 'failed');
      return null;
    })));
    for (const o of found) {
      if (!o || !ok(o)) continue; // checked again: two dishes can end on the same page
      offered.add(urlKey(o.url));
      options.push(o);
    }
  }
  return options;
}
