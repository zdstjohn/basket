import 'server-only';
import { fakeOn } from '@/lib/fake';
import { findFlags } from '@/lib/domain/flags';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { fetchRecipePageAt, ImportError } from '../import-url';
import { extractRecipeJsonLd, type ExtractedRecipe } from '../jsonld';
import { givesNothing, siteForHost } from '../sites';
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
/** Pages read in one search: four for up to four recipes, else three more than are looked for. */
const FEW_READS = 4;
const SPARE_READS = 3;
const MIN_INGREDIENTS = 3;
/** Dishes looked up by name past the ones the pages left, for those the web has no readable page for either. */
const SPARE_LOOKUPS = 3;
/** Past this long, no more look-ups after the first: the phone is waiting. */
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
    // The page's own photo first: Spoonacular's copy is 636 px wide at best, and cropped.
    image: page.recipe.image || lead.image || '',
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

export interface FinderOptions {
  leads: Lead[];
  people: Person[];
  savedUrls: Set<string>;
  read?: (url: string, note?: NotePage) => Promise<OwnPage | null>;
  lookUp?: LookUp;
  /** What the household left out this week, by a recipe's name and its lines. */
  leftOut?: (title: string, lines: string[]) => boolean;
  /** Filled in with why pages gave no recipe, "host: reason" → count. Nothing else is ever logged. */
  drops?: Record<string, number>;
  /**
   * Given each recipe the moment it has passed every check, before slower pages are in. False when another search
   * already has that dish: this one then goes on looking.
   */
  take?: (o: RecipeOption) => boolean;
  /** Dishes other searches already have, by name: never looked up here. */
  taken?: (title: string) => boolean;
}

export interface Finder {
  /** Up to `n` more recipes, going on where the last call stopped. */
  find: (n: number) => Promise<RecipeOption[]>;
}

/**
 * New recipes for Plan my week: Spoonacular's leads, each read from its own page. A lead is dropped when it
 * is already saved, is not http(s), or its Spoonacular strings hold an allergen; a page is dropped when it
 * has no recipe or under three ingredients, ends on spoonacular.com or on a saved recipe, or its own
 * ingredients hold an allergen. Every fact comes from the page; the lead gives only the title, and an image when the page has none.
 *
 * A site known to give a server nothing is never read, and one that refuses now is not asked again. When the pages left
 * are too few, `lookUp` finds the dishes not read by name elsewhere, in the leads' order: such a recipe is all its own
 * page's, title and image too, passes the same checks, and is never a dish the family has saved or this answer already holds.
 *
 * Each recipe wanted is looked for on its own, all at the same time: a page in the leads' order while there are some,
 * then a dish by its name, then the next, until one passes. So a look-up (a paid search) starts at once when it is sure
 * to be needed, and never while the pages being read could still be enough.
 */
export function finder(opts: FinderOptions): Finder {
  const { people, savedUrls, lookUp } = opts;
  const started = Date.now();
  const read = opts.read ?? readOwnPage;
  const take = opts.take ?? (() => true);
  const leftOut = opts.leftOut ?? (() => false);
  const seen = new Set(savedUrls);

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
  /** Dishes found by name, which a page still being read may turn out to be too. */
  const named: string[] = [];
  /** Dishes being read or looked up now. */
  const underWay = new Set<Lead>();
  /** Leads that are done with: taken, dropped for good, or looked up. The others may be looked up by name. */
  const done = new Set<Lead>();

  const queue = leads.filter((lead) => {
    if (lead.url === '') return false;
    const host = hostOf(lead.url);
    const why = givesNothing(host);
    if (why) drop(host, `skipped (${why})`);
    return why === null;
  });

  let goal = 0;
  let most = 0;
  let reads = 0;
  let lookUps = 0;
  let fromPages = 0;

  const add = (o: RecipeOption): boolean => {
    if (!take(o)) return false;
    offered.add(urlKey(o.url));
    options.push(o);
    return true;
  };

  /** The next page worth reading, or null when there is none or enough were read. */
  const nextPage = (): Lead | null => {
    while (reads < most && queue.length > 0) {
      const lead = queue.shift() as Lead;
      if (!refusing.has(hostOf(lead.url))) return lead;
    }
    return null;
  };

  const readPage = async (lead: Lead): Promise<boolean> => {
    reads += 1;
    const page = await read(lead.url, (why, refused) => {
      const host = hostOf(lead.url);
      drop(host, why);
      if (refused) refusing.add(host);
    }).catch(() => null);
    if (!page || page.recipe.ingredients.length < MIN_INGREDIENTS) return false;
    const finalUrl = httpUrl(page.finalUrl);
    if (!finalUrl || isSpoonacularUrl(finalUrl)) return false;
    done.add(lead);
    const key = urlKey(finalUrl);
    if (savedUrls.has(key) || offered.has(key) || knownDish(lead.title, named, [])) return false;
    if (hasAllergy([...page.recipe.ingredients, lead.title, page.recipe.name], people)) return false;
    if (leftOut(lead.title, page.recipe.ingredients)) return false;
    const option = toOption(lead, { ...page, finalUrl });
    if (!option || !add(option)) return false;
    fromPages += 1;
    return true;
  };

  const isKnown = (title: string): boolean => knownDish(title, options.map((o) => o.title), savedUrls);
  const ok = (o: RecipeOption): boolean => {
    const key = urlKey(o.url);
    return !isSpoonacularUrl(o.url) && !savedUrls.has(key) && !offered.has(key) && !isKnown(o.title)
      && o.ingredients.length >= MIN_INGREDIENTS && !hasAllergy([...o.ingredients, o.title], people) && !leftOut(o.title, o.ingredients);
  };

  /** The next dish to look up by name, or null when there is none, enough were, or the phone has waited too long. */
  const nextName = (): Lead | null => {
    if (!lookUp || lookUps >= goal - fromPages + SPARE_LOOKUPS) return null;
    if (lookUps > 0 && Date.now() - started > LOOKUP_AGAIN_MS) return null;
    for (const lead of leads) {
      if (done.has(lead) || underWay.has(lead)) continue;
      if (!isKnown(lead.title) && !opts.taken?.(lead.title) && !knownDish(lead.title, [...underWay].map((l) => l.title), [])) return lead;
      done.add(lead);
    }
    return null;
  };

  const lookUpName = async (lead: Lead): Promise<boolean> => {
    lookUps += 1;
    done.add(lead);
    const o = await (lookUp as LookUp)(lead.title, { ok, quick: looksQuick(lead) }).catch((e: unknown) => {
      drop('web search', e instanceof Error ? e.message : 'failed');
      return null;
    });
    if (!o || !ok(o) || !add(o)) return false; // checked again: two dishes can end on the same page
    named.push(o.title);
    return true;
  };

  /** One recipe: tries lead after lead until one passes, or nothing is left to try. */
  const one = async (): Promise<void> => {
    for (;;) {
      const page = nextPage();
      const lead = page ?? nextName();
      if (!lead) return;
      underWay.add(lead);
      const found = await (page ? readPage(lead) : lookUpName(lead));
      underWay.delete(lead);
      if (found) return;
    }
  };

  return {
    async find(n) {
      const from = options.length;
      goal = from + n;
      most = goal <= FEW_READS ? FEW_READS : goal + SPARE_READS;
      // A page that fails late leaves a dish to look up by name, after the others had stopped: they go again.
      for (let tried = -1; options.length < goal && tried !== reads + lookUps;) {
        tried = reads + lookUps;
        await Promise.all(Array.from({ length: goal - options.length }, one));
      }
      return options.slice(from);
    },
  };
}

/** `want` new recipes and one to spare (for Try another), from one list of leads. */
export const discoverNew = (opts: FinderOptions & { want: number }): Promise<RecipeOption[]> =>
  finder(opts).find(opts.want + 1);
