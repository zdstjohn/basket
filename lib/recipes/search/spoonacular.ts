import 'server-only';
import { fakeOn } from '@/lib/fake';
import type { IngredientLine, Role } from '@/lib/domain/types';
import type { Taste } from '@/lib/domain/tastes';
import type { Cuisine } from '@/lib/domain/variety';
import { cleanFoodName } from '@/lib/domain/food-name';
import { bestPhotoUrl } from '@/lib/photos/best-url';
import { httpUrl, isSpoonacularUrl } from '../url';
import { clampOption } from './clamp';
import { fakeCravingLeads, fakeLeads, fakeSpoonacular, fakeTasteLeads } from './fake';
import { SourceLimitError, type RecipeOption, type SearchMeter } from './provider';

interface SpoonIngredient {
  name?: unknown; amount?: unknown; unit?: unknown; aisle?: unknown; original?: unknown;
}
interface SpoonResult {
  title?: unknown; image?: unknown; sourceUrl?: unknown; spoonacularSourceUrl?: unknown;
  sourceName?: unknown; aggregateLikes?: unknown; readyInMinutes?: unknown; servings?: unknown;
  extendedIngredients?: SpoonIngredient[];
  analyzedInstructions?: unknown;
  cuisines?: unknown;
}

/** `analyzedInstructions[].steps[].step`, in order, from the search response itself (no extra request). */
function stepsOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((block: unknown) => {
    const steps = block && typeof block === 'object' ? (block as { steps?: unknown }).steps : null;
    if (!Array.isArray(steps)) return [];
    return steps.flatMap((s: unknown) => {
      const t = s && typeof s === 'object' ? str((s as { step?: unknown }).step) : null;
      return t ? [t] : [];
    });
  });
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function roleFromAisle(aisle: unknown): Role {
  const a = typeof aisle === 'string' ? aisle.toLowerCase() : '';
  if (a.includes('meat')) return 'meat';
  if (a.includes('seafood')) return 'fish';
  if (a.includes('produce')) return 'produce';
  if (a.includes('milk') || a.includes('eggs') || a.includes('dairy') || a.includes('cheese')) return 'dairy';
  if (a.includes('bakery') || a.includes('bread')) return 'bakery';
  if (a.includes('frozen')) return 'frozen';
  return 'pantry';
}

/** Words that make it another food to buy, which Spoonacular's short names leave out: "smoked salmon" comes back as "salmon". */
const KIND_WORDS = ['smoked', 'canned', 'dried', 'dry', 'cooked', 'condensed'];

/** Spoonacular's name for a line, put right from the line as the recipe wrote it. */
function nameOf(i: SpoonIngredient): string | null {
  const name = str(i.name);
  const written = str(i.original);
  if (!name || !written) return name;
  // "125 grams smoked bacon, cut into strips" is sometimes named "into strips": the written line still says what it is.
  if (cleanFoodName(name) === null) return cleanFoodName(written) ?? name;
  const said = written.toLowerCase().split(/[^a-z]+/);
  if (said.includes('or')) return name; // "fresh or dried"
  const have = name.toLowerCase().split(/[^a-z]+/);
  const at = said.indexOf(have.find((w) => said.includes(w)) ?? '');
  const lost = KIND_WORDS.filter((w) => !have.includes(w) && said.includes(w) && said.indexOf(w) < at);
  // "dry white wine" and "dry mustard" keep their own name; a dry herb is a dried one.
  const kind = lost.map((w) => (w === 'dry' ? 'dried' : w)).filter((w) => w !== 'dried' || roleFromAisle(i.aisle) === 'produce' || /spice/i.test(String(i.aisle ?? '')));
  return kind.length > 0 ? `${kind[0]} ${name}` : name;
}

function toLine(i: SpoonIngredient): IngredientLine | null {
  const canonical = nameOf(i);
  if (!canonical) return null;
  const amount = typeof i.amount === 'number' && Number.isFinite(i.amount) ? i.amount : 1;
  if (amount <= 0) return null; // "to taste" and the like
  return {
    canonical: canonical.toLowerCase().slice(0, 80),
    amount,
    unit: (str(i.unit) ?? 'each').slice(0, 30),
    role: roleFromAisle(i.aisle),
  };
}

function toOption(r: SpoonResult): RecipeOption | null {
  const title = str(r.title);
  const rawImage = httpUrl(r.image);
  if (!title || !rawImage) return null;
  const image = bestPhotoUrl(rawImage);
  const url = httpUrl(r.sourceUrl) ?? httpUrl(r.spoonacularSourceUrl);
  if (!url) return null;
  const ings = Array.isArray(r.extendedIngredients) ? r.extendedIngredients : [];
  const lines = ings.map(toLine).filter((l): l is IngredientLine => l !== null);
  return {
    source: 'spoonacular',
    url,
    site: str(r.sourceName) ?? 'Spoonacular',
    title,
    image,
    rating: null,
    ratingCount: null,
    likes: posNum(r.aggregateLikes),
    totalMinutes: posNum(r.readyInMinutes),
    servings: posNum(r.servings),
    ingredients: ings.map((i) => str(i.original)).filter((s): s is string => s !== null),
    structured: lines.length > 0 ? lines : null,
    steps: stepsOf(r.analyzedInstructions),
  };
}

/** Results asked of Spoonacular per search page. */
export const SPOON_PER_PAGE = 8;

/** Spoonacular's recipes for a query. `offset` skips the ones earlier pages showed ("Show more"). */
export async function searchSpoonacular(query: string, meter?: SearchMeter, offset = 0): Promise<RecipeOption[]> {
  return (await searchSpoonacularPage(query, meter, offset)).options;
}

/** One page of Spoonacular's recipes, and whether it has more past this page. */
export async function searchSpoonacularPage(
  query: string, meter?: SearchMeter, offset = 0,
): Promise<{ options: RecipeOption[]; more: boolean }> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return { options: offset === 0 ? await fakeSpoonacular(query) : [], more: false };
  const key = process.env.SPOONACULAR_API_KEY;
  if (!key) throw new Error('SPOONACULAR_API_KEY is not set');
  const url = new URL('https://api.spoonacular.com/recipes/complexSearch');
  url.searchParams.set('query', query);
  url.searchParams.set('number', String(SPOON_PER_PAGE));
  if (offset > 0) url.searchParams.set('offset', String(offset));
  url.searchParams.set('addRecipeInformation', 'true');
  url.searchParams.set('fillIngredients', 'true');
  if (meter) meter.spoonacularCalls++; // counted when sent, like Brave: a refused request used quota too
  const res = await fetch(url, {
    headers: { 'x-api-key': key, accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
    cache: 'no-store',
  });
  if (res.status === 402) throw new SourceLimitError();
  if (!res.ok) throw new Error(`Spoonacular search failed: HTTP ${res.status}`);
  const body = (await res.json()) as { results?: SpoonResult[]; totalResults?: unknown };
  const results = body.results ?? [];
  const total = typeof body.totalResults === 'number' && Number.isFinite(body.totalResults) ? body.totalResults : 0;
  const options = results
    .map(toOption)
    .map((o) => (o ? clampOption(o) : null))
    .filter((o): o is RecipeOption => o !== null)
    .slice(0, SPOON_PER_PAGE);
  return { options, more: total > offset + results.length };
}

/**
 * A Spoonacular find for Plan my week: only where to look. Its title and image may be shown; `url` is the
 * recipe's own page, which supplies every fact. `ingredients` are Spoonacular's strings, held in memory for
 * this request only to drop allergen leads early: never returned, stored, logged or cached.
 */
export interface Lead {
  title: string;
  /** '' when Spoonacular has none; the own page's picture is used instead. */
  image: string;
  /** '' when Spoonacular names no page but its own: only the dish's name is of use then. */
  url: string;
  ingredients: string[];
  /** Spoonacular's own time, used only to read likely quick pages first: the page's time is the one kept. */
  minutes?: number | null;
  /** The picked tastes Spoonacular says it belongs to; only a craving's search asks. */
  tastes?: Taste[];
}

/** Our kinds of cooking in Spoonacular's cuisine names. */
export const SPOON_CUISINES: Record<Cuisine, string> = {
  mexican: 'Mexican',
  italian: 'Italian',
  east_asian: 'Chinese,Japanese,Korean,Thai,Vietnamese',
  indian: 'Indian',
  mediterranean: 'Mediterranean,Greek,Middle Eastern',
  cajun: 'Cajun',
  american: 'American',
};

/** Results asked of Spoonacular per search for main courses. */
const MAINS_PER_PAGE = 20;

const OFFSET_EPOCH = Date.UTC(2026, 0, 4); // a Sunday
const WEEK_MS = 7 * 86_400_000;

/** 0, 20, 40, 60 or 80: (whole weeks between 2026-01-04 and weekStart) mod 5 × 20, so each week starts deeper in the list. */
export function weekOffset(weekStart: string): number {
  const at = Date.parse(`${weekStart}T00:00:00Z`);
  if (!Number.isFinite(at)) return 0;
  const weeks = Math.floor((at - OFFSET_EPOCH) / WEEK_MS);
  return (((weeks % 5) + 5) % 5) * 20;
}

/** Whole weeks since 2026-01-04, never negative; 0 for no date. Moves the picked tastes and their lists along. */
export function weekTurn(weekStart: string): number {
  const at = Date.parse(`${weekStart}T00:00:00Z`);
  return Number.isFinite(at) ? Math.max(0, Math.floor((at - OFFSET_EPOCH) / WEEK_MS)) : 0;
}

function toLead(r: SpoonResult): Lead | null {
  const title = str(r.title);
  if (!title) return null;
  const own = httpUrl(r.sourceUrl); // the recipe's own page only, never spoonacularSourceUrl
  const url = own && !isSpoonacularUrl(own) ? own : '';
  const image = httpUrl(r.image);
  const ings = Array.isArray(r.extendedIngredients) ? r.extendedIngredients : [];
  return {
    title,
    image: image ? bestPhotoUrl(image) : '',
    url,
    ingredients: ings.map((i) => str(i?.original)).filter((s): s is string => s !== null),
    minutes: posNum(r.readyInMinutes),
  };
}

/**
 * This week's popular main courses, for discovery only. Nothing about the family is sent: no query, no
 * excludeIngredients, intolerances or diet. Allergens are dropped on our server once the answer is back.
 */
export async function popularMains(opts: { cuisines: Cuisine[]; offset: number; meter?: SearchMeter }): Promise<Lead[]> {
  const cuisines = [...new Set(opts.cuisines)].map((c) => SPOON_CUISINES[c]);
  return findMains(
    { sort: 'popularity', offset: String(opts.offset), ...(cuisines.length > 0 ? { cuisine: cuisines.join(',') } : {}) },
    opts.meter,
  );
}

/**
 * Main courses that use foods the household said it has, most used first. Only the food names are sent, as a typed
 * search sends them: nothing about people, allergies or the week.
 */
export async function mainsUsing(opts: { foods: string[]; meter?: SearchMeter }): Promise<Lead[]> {
  return findMains({ sort: 'max-used-ingredients', includeIngredients: opts.foods.join(',') }, opts.meter);
}

/** The picked tastes in Spoonacular's cuisine names. */
export const SPOON_TASTES: Record<Taste, string> = {
  italian: 'Italian', mexican: 'Mexican', american: 'American', thai: 'Thai', indian: 'Indian', chinese: 'Chinese',
  japanese: 'Japanese', greek: 'Greek', korean: 'Korean', middle_eastern: 'Middle Eastern', vietnamese: 'Vietnamese',
  french: 'French', spanish: 'Spanish', cajun: 'Cajun', southern: 'Southern',
};

/** One taste's list is far shorter than all of them together, so the weeks step through three pages, not five. */
const TASTE_PAGES = 3;

/**
 * Popular main courses of one kind of cooking; each week starts a page deeper. A list too short for this week's page is
 * read from its top instead (a second request). Nothing about the family is sent.
 */
export async function tasteMains(opts: { taste: Taste; turn: number; meter?: SearchMeter }): Promise<Lead[]> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeTasteLeads(opts.taste);
  const params = { sort: 'popularity', cuisine: SPOON_TASTES[opts.taste] };
  const offset = (opts.turn % TASTE_PAGES) * MAINS_PER_PAGE;
  const leads = await findMains({ ...params, offset: String(offset) }, opts.meter);
  if (offset === 0 || leads.length >= MAINS_PER_PAGE / 2) return leads;
  const top = await findMains({ ...params, offset: '0' }, opts.meter);
  return [...leads, ...top.filter((t) => !leads.some((l) => l.title === t.title))];
}

/** A craving's list worth keeping to the picked cuisines; a shorter one is asked for again from any. */
const FEW_CRAVED = 3;

/**
 * Popular main courses for a craving ("tacos"), of the picked cuisines when any has some. Only the craving's own words
 * and the cuisines are sent, as a typed search sends them: nothing about the family.
 */
export async function cravingMains(opts: { food: string; tastes: Taste[]; meter?: SearchMeter }): Promise<Lead[]> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeCravingLeads(opts.food, opts.tastes);
  const params = { sort: 'popularity', query: opts.food };
  if (opts.tastes.length > 0) {
    const cuisine = opts.tastes.map((t) => SPOON_TASTES[t]).join(',');
    const leads = await findMains({ ...params, cuisine }, opts.meter, opts.tastes);
    if (leads.length >= FEW_CRAVED) return leads;
  }
  return findMains(params, opts.meter, opts.tastes);
}

/** Which of `tastes` Spoonacular files a recipe under. */
function tastesOf(cuisines: unknown, tastes: Taste[]): Taste[] {
  if (!Array.isArray(cuisines)) return [];
  const named = cuisines.flatMap((c) => (typeof c === 'string' ? [c.toLowerCase()] : []));
  return tastes.filter((t) => named.includes(SPOON_TASTES[t].toLowerCase()));
}

async function findMains(params: Record<string, string>, meter?: SearchMeter, tastes: Taste[] = []): Promise<Lead[]> {
  if (fakeOn('RECIPE_SEARCH_FAKE')) return fakeLeads();
  const key = process.env.SPOONACULAR_API_KEY;
  if (!key) throw new Error('SPOONACULAR_API_KEY is not set');
  const url = new URL('https://api.spoonacular.com/recipes/complexSearch');
  url.searchParams.set('type', 'main course');
  url.searchParams.set('number', String(MAINS_PER_PAGE));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('addRecipeInformation', 'true');
  url.searchParams.set('fillIngredients', 'true');
  if (meter) meter.spoonacularCalls++; // counted when sent, as searchSpoonacular does
  const res = await fetch(url, {
    headers: { 'x-api-key': key, accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
    cache: 'no-store',
  });
  if (res.status === 402) throw new SourceLimitError();
  if (!res.ok) throw new Error(`Spoonacular mains failed: HTTP ${res.status}`);
  const body = (await res.json()) as { results?: SpoonResult[] };
  return (Array.isArray(body.results) ? body.results : []).flatMap((r): Lead[] => {
    const lead = toLead(r);
    if (!lead) return [];
    const of = tastesOf(r.cuisines, tastes);
    return [of.length > 0 ? { ...lead, tastes: of } : lead];
  });
}
